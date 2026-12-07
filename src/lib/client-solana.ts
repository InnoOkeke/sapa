import { Connection, Transaction, VersionedTransaction } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";

function formatWalletSendError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/User rejected|rejected the request|cancelled|declined/i.test(msg)) {
    return "Transaction approval was cancelled in your wallet.";
  }
  if (/6001|0x1771|SlippageToleranceExceeded/i.test(msg)) {
    return "Price moved right before execution. Tap the button again to confirm at a fresh quote.";
  }
  if (/InsufficientFundsForRent|InsufficientFunds|0x1\b/i.test(msg)) {
    return "Insufficient SOL balance for this swap plus Solana account rent and network fees.";
  }
  if (/Blockhash not found|block height exceeded/i.test(msg)) {
    return "Transaction expired before confirmation. Please tap again for a fresh blockhash.";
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
 * connected Solana wallet to sign & send it on Mainnet, and wait via HTTPS polling
 * for confirmation (reliable across mobile browsers and Cloudflare Workers).
 */
export async function signAndSendBase64Transaction(params: {
  transactionBase64: string;
  connection: Connection;
  sendTransaction: WalletContextState["sendTransaction"];
  lastValidBlockHeight?: number;
}): Promise<string> {
  const bytes = Uint8Array.from(atob(params.transactionBase64), (c) => c.charCodeAt(0));

  let tx: Transaction | VersionedTransaction;
  try {
    tx = VersionedTransaction.deserialize(bytes);
  } catch {
    tx = Transaction.from(bytes);
  }

  let signature: string;
  try {
    signature = await params.sendTransaction(tx, params.connection, {
      skipPreflight: false,
      preflightCommitment: "confirmed",
      maxRetries: 3,
    });
  } catch (err) {
    throw new Error(formatWalletSendError(err));
  }

  await waitForSignatureConfirmation(signature);
  return signature;
}
