import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_DECIMALS = 6;

export function getSolanaConnection(): Connection {
  const rpcUrl =
    process.env.SOLANA_RPC_URL?.trim() ||
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() ||
    "https://api.mainnet-beta.solana.com";
  return new Connection(rpcUrl, "confirmed");
}

export function isValidSolanaAddress(value: string): boolean {
  try {
    new PublicKey(value);
    return true;
  } catch {
    return false;
  }
}

export interface OnchainRawBalance {
  mint: string;
  decimals: number;
  uiAmount: number;
  rawAmount: string;
  isToken2022: boolean;
}

/**
 * Fetch live SOL, SPL, and Token-2022 balances from Solana Mainnet-Beta.
 */
export async function getWalletBalances(walletAddress: string): Promise<OnchainRawBalance[]> {
  const owner = new PublicKey(walletAddress);
  const connection = getSolanaConnection();

  const [lamports, splAccounts, token2022Accounts] = await Promise.all([
    connection.getBalance(owner, "confirmed"),
    connection.getParsedTokenAccountsByOwner(
      owner,
      { programId: TOKEN_PROGRAM_ID },
      "confirmed"
    ),
    connection.getParsedTokenAccountsByOwner(
      owner,
      { programId: TOKEN_2022_PROGRAM_ID },
      "confirmed"
    ),
  ]);

  const byMint = new Map<string, OnchainRawBalance>();

  if (lamports > 0) {
    byMint.set(WSOL_MINT, {
      mint: WSOL_MINT,
      decimals: 9,
      uiAmount: lamports / LAMPORTS_PER_SOL,
      rawAmount: String(lamports),
      isToken2022: false,
    });
  }

  const collectAccounts = (
    accounts: typeof splAccounts.value,
    isToken2022: boolean
  ) => {
    for (const acc of accounts) {
      const parsed = acc.account.data.parsed as {
        info?: {
          mint?: string;
          tokenAmount?: {
            amount?: string;
            decimals?: number;
            uiAmount?: number | null;
          };
        };
      };
      const mint = parsed.info?.mint;
      const tokenAmount = parsed.info?.tokenAmount;
      if (!mint || !tokenAmount) continue;

      const rawStr = tokenAmount.amount || "0";
      const uiAmount = tokenAmount.uiAmount ?? 0;
      const decimals = tokenAmount.decimals ?? 0;
      if (uiAmount <= 0 || rawStr === "0") continue;

      const existing = byMint.get(mint);
      if (existing) {
        const sumRaw = BigInt(existing.rawAmount) + BigInt(rawStr);
        existing.rawAmount = sumRaw.toString();
        existing.uiAmount += uiAmount;
      } else {
        byMint.set(mint, {
          mint,
          decimals,
          uiAmount,
          rawAmount: rawStr,
          isToken2022,
        });
      }
    }
  };

  collectAccounts(splAccounts.value, false);
  collectAccounts(token2022Accounts.value, true);

  return Array.from(byMint.values());
}

/**
 * Verify that a Solana Mainnet transaction signature is confirmed and succeeded.
 */
export async function verifyTransactionConfirmed(signature: string): Promise<{
  confirmed: boolean;
  blockTime: number | null;
  errorMessage: string | null;
}> {
  const connection = getSolanaConnection();
  const tx = await connection.getParsedTransaction(signature, {
    maxSupportedTransactionVersion: 0,
    commitment: "confirmed",
  });

  if (!tx) {
    return {
      confirmed: false,
      blockTime: null,
      errorMessage: "Transaction not yet found or confirmed on Solana Mainnet.",
    };
  }

  if (tx.meta?.err) {
    return {
      confirmed: false,
      blockTime: tx.blockTime ?? null,
      errorMessage: `Transaction failed onchain: ${JSON.stringify(tx.meta.err)}`,
    };
  }

  return {
    confirmed: true,
    blockTime: tx.blockTime ?? null,
    errorMessage: null,
  };
}

/**
 * Check whether a wallet already has an initialized USDC Associated Token Account.
 */
export async function getUsdcAtaStatus(ownerAddress: string): Promise<{
  ataAddress: string;
  exists: boolean;
}> {
  const connection = getSolanaConnection();
  const owner = new PublicKey(ownerAddress);
  const usdcMint = new PublicKey(USDC_MINT);
  const ata = getAssociatedTokenAddressSync(usdcMint, owner, false, TOKEN_PROGRAM_ID);
  const info = await connection.getAccountInfo(ata, "confirmed");
  return {
    ataAddress: ata.toBase58(),
    exists: info !== null,
  };
}
