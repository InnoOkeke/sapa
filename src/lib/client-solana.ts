import { Connection, Transaction, VersionedTransaction } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";

/**
 * Decode a base64-encoded legacy Transaction or VersionedTransaction, prompt the
 * connected Solana wallet to sign & send it on Mainnet, and wait for confirmation.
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

  const signature = await params.sendTransaction(tx, params.connection, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
  });

  if (params.lastValidBlockHeight && params.lastValidBlockHeight > 0) {
    const latest = await params.connection.getLatestBlockhash("confirmed");
    await params.connection.confirmTransaction(
      {
        signature,
        blockhash: latest.blockhash,
        lastValidBlockHeight: params.lastValidBlockHeight,
      },
      "confirmed"
    );
  } else {
    await params.connection.confirmTransaction(signature, "confirmed");
  }

  return signature;
}
