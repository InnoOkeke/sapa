import { Connection, Transaction, VersionedTransaction } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import { encodeBase58, normalizeSolanaSignature } from "@/lib/solana-sig";
import { reportClientEvent } from "@/lib/telemetry";

export { encodeBase58, normalizeSolanaSignature };

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function isUserRejectionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /User rejected|rejected the request|cancelled|declined|4001/i.test(msg);
}

function formatWalletSendError(err: unknown): string {
  const rawMsg = err instanceof Error ? err.message : String(err);
  const msg = rawMsg?.trim() || (err instanceof Error ? err.name : "");
  if (/User rejected|rejected the request|cancelled|declined|4001/i.test(msg)) {
    return "Transaction approval was cancelled in your wallet.";
  }
  if (/6001|0x1771|SlippageToleranceExceeded/i.test(msg)) {
    return "Price moved right before execution. Tap Prepare again to confirm at a fresh quote.";
  }
  if (/InsufficientFundsForRent|InsufficientFunds|0x1\b/i.test(msg)) {
    return "Insufficient SOL balance for this swap plus Solana account rent and network fees.";
  }
  if (/Blockhash not found|block height exceeded/i.test(msg)) {
    return "Transaction expired before confirmation. Please prepare again for a fresh blockhash.";
  }
  if (/WalletSendTransactionError/i.test(msg)) {
    return "Wallet could not open the send dialog. Reconnect your wallet and tap Approve in Wallet again.";
  }
  return msg || "Transaction failed.";
}

/**
 * Check a transaction's confirmation status once over HTTPS.
 */
export async function pollSignatureStatusOnce(signature: string): Promise<{
  confirmed: boolean;
  err: string | null;
}> {
  const res = await fetch(
    `/api/swap/status?signature=${encodeURIComponent(signature)}`,
    { cache: "no-store" }
  );
  if (!res.ok) {
    return { confirmed: false, err: null };
  }
  const json = (await res.json()) as {
    confirmed?: boolean;
    err?: string | null;
  };
  return {
    confirmed: Boolean(json.confirmed),
    err: json.err ?? null,
  };
}

async function waitForSignatureConfirmation(signature: string): Promise<boolean> {
  const maxAttempts = 20;
  for (let i = 0; i < maxAttempts; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    try {
      const status = await pollSignatureStatusOnce(signature);
      if (status.err) {
        throw new Error(`Onchain execution failed: ${status.err}`);
      }
      if (status.confirmed) {
        return true;
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("Onchain execution failed:")) {
        throw err;
      }
    }
  }
  return false;
}

/**
 * Decode a base64-encoded legacy Transaction or VersionedTransaction, prompt the
 * connected Solana wallet to sign & send it on Mainnet (with signTransaction +
 * /api/swap/send fallback for mobile/Wallet Standard wallets whose sendTransaction
 * fails), normalize Base64/Base58 signatures, notify onSubmitted immediately, and
 * poll over HTTPS for confirmation. Returns { signature, confirmed }.
 */
export async function signAndSendBase64Transaction(params: {
  transactionBase64: string;
  connection: Connection;
  sendTransaction: WalletContextState["sendTransaction"];
  signTransaction?: WalletContextState["signTransaction"];
  lastValidBlockHeight?: number;
  walletName?: string | null;
  walletAddress?: string | null;
  onSubmitted?: (signature: string) => void;
}): Promise<{ signature: string; confirmed: boolean }> {
  const bytes = Uint8Array.from(atob(params.transactionBase64), (c) => c.charCodeAt(0));

  let tx: Transaction | VersionedTransaction;
  try {
    tx = VersionedTransaction.deserialize(bytes);
  } catch {
    tx = Transaction.from(bytes);
  }

  let rawSignature: string;
  try {
    rawSignature = await params.sendTransaction(tx, params.connection, {
      skipPreflight: false,
      maxRetries: 3,
    });
  } catch (sendErr) {
    if (!isUserRejectionError(sendErr) && params.signTransaction) {
      try {
        const signedTx = await params.signTransaction(tx);
        const signedBytes =
          signedTx instanceof VersionedTransaction
            ? signedTx.serialize()
            : signedTx.serialize({
                requireAllSignatures: false,
                verifySignatures: false,
              });
        const sendRes = await fetch("/api/swap/send", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            signedTransactionBase64: uint8ArrayToBase64(signedBytes),
          }),
        });
        const sendJson = (await sendRes.json()) as { signature?: string; error?: string };
        if (!sendRes.ok || !sendJson.signature) {
          throw new Error(sendJson.error || "Could not broadcast signed transaction.");
        }
        rawSignature = sendJson.signature;
      } catch (fallbackErr) {
        if (!isUserRejectionError(fallbackErr)) {
          reportClientEvent({
            kind: "swap_error",
            code: fallbackErr instanceof Error ? fallbackErr.name : "send_fallback_error",
            message: formatWalletSendError(fallbackErr),
            walletName: params.walletName,
            walletAddress: params.walletAddress,
          });
        }
        throw new Error(formatWalletSendError(fallbackErr));
      }
    } else {
      if (!isUserRejectionError(sendErr)) {
        reportClientEvent({
          kind: "swap_error",
          code: sendErr instanceof Error ? sendErr.name : "send_error",
          message: formatWalletSendError(sendErr),
          walletName: params.walletName,
          walletAddress: params.walletAddress,
        });
      }
      throw new Error(formatWalletSendError(sendErr));
    }
  }

  const signature = normalizeSolanaSignature(rawSignature);
  params.onSubmitted?.(signature);

  const confirmed = await waitForSignatureConfirmation(signature);
  if (!confirmed) {
    reportClientEvent({
      kind: "confirm_timeout",
      code: "confirm_poll_timeout",
      message: `Confirmation still pending after 30s for ${signature}`,
      walletName: params.walletName,
      walletAddress: params.walletAddress,
    });
  }

  return { signature, confirmed };
}
