import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createCloseAccountInstruction,
  createRevokeInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import {
  LAMPORTS_PER_SOL,
  parseWalletHygieneAccounts,
  type RawParsedTokenAccount,
  type TokenProgramKind,
  type WalletHygieneSummary,
} from "@/lib/wallet-hygiene";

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

const FALLBACK_INDEXED_SOLANA_RPC = "https://api.mainnet-beta.solana.com";

function getIndexedRpcCandidates(): string[] {
  const configured = process.env.SOLANA_RPC_URL?.trim() || "";
  if (configured && !configured.toLowerCase().includes("publicnode.com")) {
    return [configured, FALLBACK_INDEXED_SOLANA_RPC];
  }
  return [FALLBACK_INDEXED_SOLANA_RPC];
}

async function fetchParsedTokenAccountsByProgram(
  ownerAddress: string,
  programId: string
): Promise<RawParsedTokenAccount[]> {
  const candidates = getIndexedRpcCandidates();
  let lastError: Error | null = null;

  for (const rpcUrl of candidates) {
    try {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getTokenAccountsByOwner",
          params: [
            ownerAddress,
            { programId },
            { encoding: "jsonParsed", commitment: "confirmed" },
          ],
        }),
        cache: "no-store",
      });

      const json = (await res.json()) as {
        result?: { value?: RawParsedTokenAccount[] };
        error?: { message?: string };
      };

      if (!res.ok || json.error) {
        throw new Error(json.error?.message || `RPC HTTP ${res.status}`);
      }

      return Array.isArray(json.result?.value) ? json.result.value : [];
    } catch (err) {
      lastError = err instanceof Error ? err : new Error("Failed to query Solana token accounts.");
    }
  }

  throw lastError || new Error("Failed to query Solana token accounts.");
}

/**
 * Reads all SPL Token and Token-2022 accounts for a wallet and classifies
 * closeable empty accounts (reclaimable rent SOL) plus active delegated approvals.
 */
export async function getWalletHygieneOnchain(
  walletAddress: string,
  metadataByMint?: Record<string, { symbol?: string | null; name?: string | null; imageUrl?: string | null }>
): Promise<WalletHygieneSummary> {
  const owner = new PublicKey(walletAddress).toBase58();
  const [splRes, token2022Res] = await Promise.allSettled([
    fetchParsedTokenAccountsByProgram(owner, TOKEN_PROGRAM_ID.toBase58()),
    fetchParsedTokenAccountsByProgram(owner, TOKEN_2022_PROGRAM_ID.toBase58()),
  ]);

  const splAccounts = splRes.status === "fulfilled" ? splRes.value : [];
  const token2022Accounts = token2022Res.status === "fulfilled" ? token2022Res.value : [];

  if (splRes.status === "rejected" && token2022Res.status === "rejected") {
    throw splRes.reason instanceof Error
      ? splRes.reason
      : new Error("Failed to load wallet token accounts from Solana RPC.");
  }

  return parseWalletHygieneAccounts({
    splAccounts,
    token2022Accounts,
    metadataByMint,
  });
}

async function getLatestBlockhashWithFallback() {
  try {
    return await getSolanaConnection().getLatestBlockhash("confirmed");
  } catch {
    return new Connection(FALLBACK_INDEXED_SOLANA_RPC, "confirmed").getLatestBlockhash("confirmed");
  }
}

/**
 * Re-verifies onchain state and builds an unsigned legacy Solana Transaction
 * to either close empty token accounts (reclaim rent SOL) or revoke active delegates.
 */
export async function buildWalletHygieneTransaction(params: {
  ownerAddress: string;
  action: "reclaim_sol" | "revoke_approvals";
  targets: Array<{ tokenAccount: string; program: TokenProgramKind }>;
}): Promise<{
  transactionBase64: string;
  instructionCount: number;
  lastValidBlockHeight: number;
  estimatedSolReclaimed: number;
}> {
  const ownerPk = new PublicKey(params.ownerAddress);
  const requested = params.targets.slice(0, 12);
  const hygiene = await getWalletHygieneOnchain(ownerPk.toBase58());

  const tx = new Transaction();
  let estimatedLamports = 0;

  if (params.action === "reclaim_sol") {
    const closeableMap = new Map(
      hygiene.closeableAccounts.map((acc) => [acc.tokenAccount, acc] as const)
    );
    const seen = new Set<string>();

    for (const target of requested) {
      if (seen.has(target.tokenAccount)) continue;
      seen.add(target.tokenAccount);
      const match = closeableMap.get(target.tokenAccount);
      if (!match) continue;

      const programId =
        match.program === "token-2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
      tx.add(
        createCloseAccountInstruction(
          new PublicKey(match.tokenAccount),
          ownerPk,
          ownerPk,
          [],
          programId
        )
      );
      estimatedLamports += match.lamports;
    }

    if (tx.instructions.length === 0) {
      throw new Error("No eligible empty token accounts found to close.");
    }
  } else {
    const revocableMap = new Map(
      hygiene.approvals.filter((a) => a.canRevoke).map((a) => [a.tokenAccount, a] as const)
    );
    const seen = new Set<string>();

    for (const target of requested) {
      if (seen.has(target.tokenAccount)) continue;
      seen.add(target.tokenAccount);
      const match = revocableMap.get(target.tokenAccount);
      if (!match) continue;

      const programId =
        match.program === "token-2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
      tx.add(
        createRevokeInstruction(
          new PublicKey(match.tokenAccount),
          ownerPk,
          [],
          programId
        )
      );
    }

    if (tx.instructions.length === 0) {
      throw new Error("No active revocable token approvals found.");
    }
  }

  const { blockhash, lastValidBlockHeight } = await getLatestBlockhashWithFallback();
  tx.feePayer = ownerPk;
  tx.recentBlockhash = blockhash;

  const serialized = tx.serialize({
    requireAllSignatures: false,
    verifySignatures: false,
  });

  return {
    transactionBase64: Buffer.from(serialized).toString("base64"),
    instructionCount: tx.instructions.length,
    lastValidBlockHeight,
    estimatedSolReclaimed: estimatedLamports / LAMPORTS_PER_SOL,
  };
}
