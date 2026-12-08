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
  extractWalletTokenHintsFromTransactions,
  parseWalletHygieneAccounts,
  type MintMetadataHint,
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

const PUBLICNODE_FALLBACK_RPC = "https://solana-rpc.publicnode.com";

const CORE_SOLANA_HYGIENE_MINTS = [
  WSOL_MINT,
  USDC_MINT,
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", // JUP
  "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", // BONK
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
];

export function getPrimaryRpcUrl(): string {
  return (
    process.env.SOLANA_RPC_URL?.trim() ||
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() ||
    PUBLICNODE_FALLBACK_RPC
  );
}

async function rpcJsonPost<T>(rpcUrl: string, method: string, params: unknown[]): Promise<T> {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params,
    }),
    cache: "no-store",
  });

  const json = (await res.json()) as {
    result?: T;
    error?: { message?: string };
  };

  if (!res.ok || json.error || json.result === undefined) {
    throw new Error(json.error?.message || `RPC HTTP ${res.status}`);
  }

  return json.result;
}

async function fetchParsedTokenAccountsByProgram(
  rpcUrl: string,
  ownerAddress: string,
  programId: string
): Promise<RawParsedTokenAccount[]> {
  const result = await rpcJsonPost<{ value?: RawParsedTokenAccount[] }>(
    rpcUrl,
    "getTokenAccountsByOwner",
    [ownerAddress, { programId }, { encoding: "jsonParsed", commitment: "confirmed" }]
  );
  return Array.isArray(result?.value) ? result.value : [];
}

async function fetchParsedTokenAccountsByPubkeys(
  rpcUrl: string,
  pubkeys: string[],
  expectedOwner: string
): Promise<{
  splAccounts: RawParsedTokenAccount[];
  token2022Accounts: RawParsedTokenAccount[];
}> {
  const unique = Array.from(new Set(pubkeys.filter(Boolean)));
  const splAccounts: RawParsedTokenAccount[] = [];
  const token2022Accounts: RawParsedTokenAccount[] = [];
  const splProg = TOKEN_PROGRAM_ID.toBase58();
  const t22Prog = TOKEN_2022_PROGRAM_ID.toBase58();
  const isPublicNode = rpcUrl.toLowerCase().includes("publicnode.com");
  const chunkSize = isPublicNode ? 10 : 90;

  for (let i = 0; i < unique.length; i += chunkSize) {
    if (i > 0 && isPublicNode) {
      await new Promise((resolve) => setTimeout(resolve, 120));
    }

    const chunk = unique.slice(i, i + chunkSize);
    let result: {
      value?: Array<{
        lamports?: number;
        owner?: string;
        data?: {
          parsed?: {
            info?: Record<string, unknown>;
          };
        };
      } | null>;
    } | null = null;

    try {
      result = await rpcJsonPost(rpcUrl, "getMultipleAccounts", [
        chunk,
        { encoding: "jsonParsed", commitment: "confirmed" },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (/rate limit|429|too many/i.test(msg)) {
        await new Promise((resolve) => setTimeout(resolve, 450));
        try {
          result = await rpcJsonPost(rpcUrl, "getMultipleAccounts", [
            chunk,
            { encoding: "jsonParsed", commitment: "confirmed" },
          ]);
        } catch (retryErr) {
          if (i > 0) break;
          throw retryErr;
        }
      } else {
        if (i > 0) break;
        throw err;
      }
    }

    const values = Array.isArray(result?.value) ? result.value : [];
    for (let idx = 0; idx < chunk.length; idx++) {
      const account = values[idx];
      if (!account) continue;

      const info = account.data?.parsed?.info as { owner?: string } | undefined;
      if (!info || info.owner !== expectedOwner) continue;

      const wrapped: RawParsedTokenAccount = {
        pubkey: chunk[idx],
        account: {
          lamports: account.lamports,
          data: account.data as NonNullable<RawParsedTokenAccount["account"]>["data"],
        },
      };

      if (account.owner === splProg) {
        splAccounts.push(wrapped);
      } else if (account.owner === t22Prog) {
        token2022Accounts.push(wrapped);
      }
    }
  }

  return { splAccounts, token2022Accounts };
}

async function discoverRecentWalletTokenHintsOnRpc(
  rpcUrl: string,
  ownerAddress: string
): Promise<{ mints: string[]; tokenAccounts: string[] }> {
  const sigs = await rpcJsonPost<Array<{ signature?: string }>>(
    rpcUrl,
    "getSignaturesForAddress",
    [ownerAddress, { limit: 5, commitment: "confirmed" }]
  );
  if (!Array.isArray(sigs) || sigs.length === 0) {
    return { mints: [], tokenAccounts: [] };
  }

  const targetSigs = sigs
    .map((s) => (typeof s.signature === "string" ? s.signature.trim() : ""))
    .filter(Boolean)
    .slice(0, 3);

  const txResults: unknown[] = [];
  for (let i = 0; i < targetSigs.length; i++) {
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    try {
      const tx = await rpcJsonPost<unknown>(rpcUrl, "getTransaction", [
        targetSigs[i],
        {
          encoding: "jsonParsed",
          maxSupportedTransactionVersion: 0,
          commitment: "confirmed",
        },
      ]);
      if (tx) txResults.push(tx);
    } catch {
      // Skip individual failed/rate-limited tx lookup
    }
  }

  return extractWalletTokenHintsFromTransactions(ownerAddress, txResults);
}

/**
 * Reads SPL Token and Token-2022 accounts for a wallet and classifies closeable
 * empty accounts (reclaimable rent SOL) plus active delegated approvals.
 * Works natively on non-indexed RPCs like `https://solana-rpc.publicnode.com`
 * via `getMultipleAccounts` (10 accounts per batch), and also supports indexed RPCs.
 */
export async function getWalletHygieneOnchain(
  walletAddress: string,
  options?: {
    candidateMints?: string[];
    metadataByMint?: Record<string, MintMetadataHint>;
  }
): Promise<WalletHygieneSummary> {
  const ownerPk = new PublicKey(walletAddress);
  const owner = ownerPk.toBase58();
  const rpcUrl = getPrimaryRpcUrl();
  const isPublicNode = rpcUrl.toLowerCase().includes("publicnode.com");
  const metadataByMint = options?.metadataByMint;

  // Use fast indexed scan only when configured RPC supports indexed queries
  if (!isPublicNode) {
    try {
      const [splRes, token2022Res] = await Promise.allSettled([
        fetchParsedTokenAccountsByProgram(rpcUrl, owner, TOKEN_PROGRAM_ID.toBase58()),
        fetchParsedTokenAccountsByProgram(rpcUrl, owner, TOKEN_2022_PROGRAM_ID.toBase58()),
      ]);
      if (splRes.status === "fulfilled" || token2022Res.status === "fulfilled") {
        const splAccounts = splRes.status === "fulfilled" ? splRes.value : [];
        const token2022Accounts =
          token2022Res.status === "fulfilled" ? token2022Res.value : [];
        return {
          ...parseWalletHygieneAccounts({
            splAccounts,
            token2022Accounts,
            metadataByMint,
          }),
          scanSource: "indexed_rpc",
        };
      }
    } catch {
      // Fall through cleanly to non-indexed getMultipleAccounts scan
    }
  }

  const baseCandidates = options?.candidateMints || [];
  const hints =
    baseCandidates.length < 6
      ? await discoverRecentWalletTokenHintsOnRpc(rpcUrl, owner).catch(() => ({
          mints: [] as string[],
          tokenAccounts: [] as string[],
        }))
      : { mints: [] as string[], tokenAccounts: [] as string[] };

  const uniqueMints = Array.from(
    new Set([...baseCandidates, ...hints.mints, ...CORE_SOLANA_HYGIENE_MINTS])
  ).slice(0, isPublicNode ? 20 : 75);

  const pubkeySet = new Set<string>(hints.tokenAccounts);
  for (const mintStr of uniqueMints) {
    try {
      const mintPk = new PublicKey(mintStr);
      pubkeySet.add(
        getAssociatedTokenAddressSync(mintPk, ownerPk, false, TOKEN_PROGRAM_ID).toBase58()
      );
    } catch {
      // Ignore malformed mint candidates
    }
  }

  for (const mintStr of uniqueMints.slice(0, isPublicNode ? 10 : 75)) {
    try {
      const mintPk = new PublicKey(mintStr);
      pubkeySet.add(
        getAssociatedTokenAddressSync(
          mintPk,
          ownerPk,
          false,
          TOKEN_2022_PROGRAM_ID
        ).toBase58()
      );
    } catch {
      // Ignore malformed mint candidates
    }
  }

  const allPubkeys = Array.from(pubkeySet).slice(0, isPublicNode ? 30 : 180);
  if (allPubkeys.length === 0) {
    return {
      ...parseWalletHygieneAccounts({ splAccounts: [], token2022Accounts: [], metadataByMint }),
      scanSource: "publicnode_discovery",
    };
  }

  const { splAccounts, token2022Accounts } = await fetchParsedTokenAccountsByPubkeys(
    rpcUrl,
    allPubkeys,
    owner
  );

  return {
    ...parseWalletHygieneAccounts({
      splAccounts,
      token2022Accounts,
      metadataByMint,
    }),
    scanSource: "publicnode_discovery",
  };
}

/**
 * Re-verifies exact target accounts via `getMultipleAccounts` on SOLANA_RPC_URL
 * (`https://solana-rpc.publicnode.com`) and builds an unsigned legacy Transaction
 * to close empty token accounts (reclaim rent SOL) or revoke active delegates.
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
  const owner = ownerPk.toBase58();
  const rpcUrl = getPrimaryRpcUrl();
  const requested = params.targets.slice(0, 10);

  const { splAccounts, token2022Accounts } = await fetchParsedTokenAccountsByPubkeys(
    rpcUrl,
    requested.map((t) => t.tokenAccount),
    owner
  );

  const hygiene = parseWalletHygieneAccounts({ splAccounts, token2022Accounts });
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

  const { blockhash, lastValidBlockHeight } = await getSolanaConnection().getLatestBlockhash(
    "confirmed"
  );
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
