import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createCloseAccountInstruction,
  createRevokeInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { PublicKey, Transaction } from "@solana/web3.js";
import {
  LAMPORTS_PER_SOL,
  extractWalletTokenHintsFromTransactions,
  parseWalletHygieneAccounts,
  type MintMetadataHint,
  type RawParsedTokenAccount,
  type TokenProgramKind,
  type WalletHygieneSummary,
} from "@/lib/wallet-hygiene";

const DEFAULT_CLIENT_PUBLICNODE_RPC = "https://solana-rpc.publicnode.com";
const WSOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const CORE_MINTS = [
  WSOL_MINT,
  USDC_MINT,
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", // JUP
  "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", // BONK
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
];

export function getClientSolanaRpcUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() || DEFAULT_CLIENT_PUBLICNODE_RPC
  );
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

async function clientRpcPost<T>(rpcUrl: string, method: string, params: unknown[]): Promise<T> {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params,
    }),
  });

  const json = (await res.json()) as {
    result?: T;
    error?: { message?: string };
  };

  if (!res.ok || json.error || json.result === undefined) {
    throw new Error(json.error?.message || `Solana RPC HTTP ${res.status}`);
  }

  return json.result;
}

async function fetchClientParsedTokenAccountsByPubkeys(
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

  for (let i = 0; i < unique.length; i += 10) {
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, 80));
    }

    const chunk = unique.slice(i, i + 10);
    let result: {
      value?: Array<{
        lamports?: number;
        owner?: string;
        data?: { parsed?: { info?: Record<string, unknown> } };
      } | null>;
    } | null = null;

    try {
      result = await clientRpcPost(rpcUrl, "getMultipleAccounts", [
        chunk,
        { encoding: "jsonParsed", commitment: "confirmed" },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (/rate limit|429|too many/i.test(msg)) {
        await new Promise((resolve) => setTimeout(resolve, 450));
        try {
          result = await clientRpcPost(rpcUrl, "getMultipleAccounts", [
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

async function discoverClientTxHints(
  rpcUrl: string,
  ownerAddress: string
): Promise<{ mints: string[]; tokenAccounts: string[] }> {
  const sigs = await clientRpcPost<Array<{ signature?: string }>>(
    rpcUrl,
    "getSignaturesForAddress",
    [ownerAddress, { limit: 6, commitment: "confirmed" }]
  );
  if (!Array.isArray(sigs) || sigs.length === 0) {
    return { mints: [], tokenAccounts: [] };
  }

  const targetSigs = sigs
    .map((s) => (typeof s.signature === "string" ? s.signature.trim() : ""))
    .filter(Boolean)
    .slice(0, 4);

  const txResults: unknown[] = [];
  for (let i = 0; i < targetSigs.length; i++) {
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    try {
      const tx = await clientRpcPost<unknown>(rpcUrl, "getTransaction", [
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
 * Scans the connected wallet directly from the browser against `NEXT_PUBLIC_SOLANA_RPC_URL`
 * (`https://solana-rpc.publicnode.com`) using `getMultipleAccounts` (chunks of 10),
 * avoiding Cloudflare Workers' shared IP rate limits.
 */
export async function scanWalletHygieneInBrowser(params: {
  walletAddress: string;
  candidateMints?: string[];
  extraMints?: string[];
  metadataByMint?: Record<string, MintMetadataHint>;
  rpcUrl?: string;
}): Promise<WalletHygieneSummary> {
  const rpcUrl = params.rpcUrl || getClientSolanaRpcUrl();
  const ownerPk = new PublicKey(params.walletAddress);
  const owner = ownerPk.toBase58();

  const hints = await discoverClientTxHints(rpcUrl, owner).catch(() => ({
    mints: [] as string[],
    tokenAccounts: [] as string[],
  }));

  const uniqueMints = Array.from(
    new Set([
      ...(params.extraMints || []),
      ...(params.candidateMints || []),
      ...hints.mints,
      ...CORE_MINTS,
    ])
  ).slice(0, 35);

  const extraMintSet = new Set(params.extraMints || []);
  const pubkeySet = new Set<string>(hints.tokenAccounts);

  for (const mintStr of uniqueMints) {
    try {
      const mintPk = new PublicKey(mintStr);
      pubkeySet.add(
        getAssociatedTokenAddressSync(mintPk, ownerPk, false, TOKEN_PROGRAM_ID).toBase58()
      );
    } catch {
      // Ignore invalid mint
    }
  }

  const t22Candidates = uniqueMints.filter((_, idx) => idx < 15).concat(Array.from(extraMintSet));
  for (const mintStr of new Set(t22Candidates)) {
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
      // Ignore invalid mint
    }
  }

  const allPubkeys = Array.from(pubkeySet).slice(0, 60);
  if (allPubkeys.length === 0) {
    return {
      ...parseWalletHygieneAccounts({
        splAccounts: [],
        token2022Accounts: [],
        metadataByMint: params.metadataByMint,
      }),
      scanSource: "publicnode_discovery",
    };
  }

  const { splAccounts, token2022Accounts } = await fetchClientParsedTokenAccountsByPubkeys(
    rpcUrl,
    allPubkeys,
    owner
  );

  return {
    ...parseWalletHygieneAccounts({
      splAccounts,
      token2022Accounts,
      metadataByMint: params.metadataByMint,
    }),
    scanSource: "publicnode_discovery",
  };
}

/**
 * Re-verifies 1–10 target accounts directly in the browser on `NEXT_PUBLIC_SOLANA_RPC_URL`
 * and builds an unsigned legacy Transaction for wallet signing.
 */
export async function buildWalletHygieneTxInBrowser(params: {
  walletAddress: string;
  action: "reclaim_sol" | "revoke_approvals";
  targets: Array<{ tokenAccount: string; program: TokenProgramKind }>;
  rpcUrl?: string;
}): Promise<{
  transactionBase64: string;
  instructionCount: number;
  lastValidBlockHeight: number;
  estimatedSolReclaimed: number;
}> {
  const rpcUrl = params.rpcUrl || getClientSolanaRpcUrl();
  const ownerPk = new PublicKey(params.walletAddress);
  const owner = ownerPk.toBase58();
  const requested = params.targets.slice(0, 10);

  const { splAccounts, token2022Accounts } = await fetchClientParsedTokenAccountsByPubkeys(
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

  const latest = await clientRpcPost<{
    value?: { blockhash?: string; lastValidBlockHeight?: number };
  }>(rpcUrl, "getLatestBlockhash", [{ commitment: "confirmed" }]);

  const blockhash = latest?.value?.blockhash;
  const lastValidBlockHeight = latest?.value?.lastValidBlockHeight;
  if (!blockhash || typeof lastValidBlockHeight !== "number") {
    throw new Error("Could not fetch latest Solana blockhash.");
  }

  tx.feePayer = ownerPk;
  tx.recentBlockhash = blockhash;

  const serialized = tx.serialize({
    requireAllSignatures: false,
    verifySignatures: false,
  });

  return {
    transactionBase64: uint8ArrayToBase64(serialized),
    instructionCount: tx.instructions.length,
    lastValidBlockHeight,
    estimatedSolReclaimed: estimatedLamports / LAMPORTS_PER_SOL,
  };
}
