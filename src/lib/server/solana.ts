import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Connection, PublicKey } from "@solana/web3.js";

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_DECIMALS = 6;

const JUPITER_BALANCES_BASE = "https://lite-api.jup.ag/ultra/v1/balances";

export function getSolanaConnection(): Connection {
  const rpcUrl =
    process.env.SOLANA_RPC_URL?.trim() ||
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() ||
    "https://solana-rpc.publicnode.com";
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

function inferDecimals(rawAmount: string, uiAmount: number): number {
  const rawNum = Number(rawAmount);
  if (!Number.isFinite(rawNum) || uiAmount <= 0 || rawNum < uiAmount) {
    return 0;
  }
  return Math.max(0, Math.min(12, Math.round(Math.log10(rawNum / uiAmount))));
}

/**
 * Fetch live SOL, SPL, and Token-2022 balances from Solana Mainnet via Jupiter Ultra Balances API.
 */
export async function getWalletBalances(walletAddress: string): Promise<OnchainRawBalance[]> {
  // Validate address format before querying upstream
  const owner = new PublicKey(walletAddress).toBase58();
  const res = await fetch(`${JUPITER_BALANCES_BASE}/${encodeURIComponent(owner)}`, {
    headers: { accept: "application/json" },
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(
      `Failed to fetch Solana Mainnet balances (${res.status}): ${body.slice(0, 180)}`
    );
  }

  const data = (await res.json()) as Record<
    string,
    { amount?: string; uiAmount?: number; slot?: number; isFrozen?: boolean }
  >;

  const balances: OnchainRawBalance[] = [];

  for (const [key, entry] of Object.entries(data)) {
    const rawAmount = entry?.amount || "0";
    const uiAmount = typeof entry?.uiAmount === "number" ? entry.uiAmount : 0;
    if (uiAmount <= 0 || rawAmount === "0") continue;

    if (key === "SOL") {
      balances.push({
        mint: WSOL_MINT,
        decimals: 9,
        uiAmount,
        rawAmount,
        isToken2022: false,
      });
    } else {
      balances.push({
        mint: key,
        decimals: inferDecimals(rawAmount, uiAmount),
        uiAmount,
        rawAmount,
        isToken2022: false,
      });
    }
  }

  return balances;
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
