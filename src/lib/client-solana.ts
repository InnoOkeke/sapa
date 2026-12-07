import { Connection, Transaction, VersionedTransaction } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,96}$/;

function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  const digits = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      const x = digits[j] * 256 + carry;
      digits[j] = x % 58;
      carry = Math.floor(x / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) {
    out += "1";
  }
  for (let i = digits.length - 1; i >= 0; i--) {
    out += BASE58_ALPHABET[digits[i]];
  }
  return out;
}

function normalizeSolanaSignature(sig: string): string {
  const clean = sig.trim();
  if (BASE58_SIG_RE.test(clean)) return clean;
  try {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    if (bytes.length === 64) {
      return encodeBase58(bytes);
    }
  } catch {
    // Ignore decode failure and return original string
  }
  return clean;
}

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

async function waitForSignatureConfirmation(signature: string): Promise<void> {
  const maxAttempts = 30;
  for (let i = 0; i < maxAttempts; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    try {
      const res = await fetch(
        `/api/swap/status?signature=${encodeURIComponent(signature)}`,
        { cache: "no-store" }
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        confirmed?: boolean;
        err?: string | null;
      };
      if (json.err) {
        throw new Error(`Onchain execution failed: ${json.err}`);
      }
      if (json.confirmed) {
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("Onchain execution failed:")) {
        throw err;
      }
    }
  }

  throw new Error(
    `Transaction submitted (${signature}), but confirmation timed out after 45s. Check Solscan for final status.`
  );
}

/**
 * Decode a base64-encoded legacy Transaction or VersionedTransaction, prompt the
 * connected Solana wallet to sign & send it on Mainnet (with signTransaction +
 * /api/swap/send fallback for mobile/Wallet Standard wallets whose sendTransaction
 * fails), normalize Base64/Base58 signatures, and wait via HTTPS polling.
 */
export async function signAndSendBase64Transaction(params: {
  transactionBase64: string;
  connection: Connection;
  sendTransaction: WalletContextState["sendTransaction"];
  signTransaction?: WalletContextState["signTransaction"];
  lastValidBlockHeight?: number;
}): Promise<string> {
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
        throw new Error(formatWalletSendError(fallbackErr));
      }
    } else {
      throw new Error(formatWalletSendError(sendErr));
    }
  }

  const signature = normalizeSolanaSignature(rawSignature);
  await waitForSignatureConfirmation(signature);
  return signature;
}
