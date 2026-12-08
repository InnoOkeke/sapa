export type TokenProgramKind = "spl-token" | "token-2022";

export const LAMPORTS_PER_SOL = 1_000_000_000;

export interface CloseableTokenAccount {
  tokenAccount: string;
  mint: string;
  program: TokenProgramKind;
  lamports: number;
  reclaimableSol: number;
  symbol: string | null;
  name: string | null;
  imageUrl: string | null;
}

export interface TokenApprovalItem {
  tokenAccount: string;
  mint: string;
  program: TokenProgramKind;
  delegate: string;
  delegatedRawAmount: string;
  delegatedUiAmount: number;
  currentUiAmount: number;
  decimals: number;
  isUnlimited: boolean;
  canRevoke: boolean;
  symbol: string | null;
  name: string | null;
  imageUrl: string | null;
}

export interface WalletHygieneSummary {
  closeableAccounts: CloseableTokenAccount[];
  totalReclaimableLamports: number;
  totalReclaimableSol: number;
  skippedUncloseableEmptyCount: number;
  approvals: TokenApprovalItem[];
  activeApprovalCount: number;
  scanSource?: "indexed_rpc" | "publicnode_discovery";
}

export interface RawParsedTokenAccount {
  pubkey?: string;
  account?: {
    lamports?: number;
    data?: {
      parsed?: {
        info?: {
          mint?: string;
          owner?: string;
          state?: string;
          closeAuthority?: string | null;
          delegate?: string | null;
          delegatedAmount?: {
            amount?: string;
            decimals?: number;
            uiAmount?: number | null;
            uiAmountString?: string;
          };
          tokenAmount?: {
            amount?: string;
            decimals?: number;
            uiAmount?: number | null;
            uiAmountString?: string;
          };
          extensions?: Array<{
            extension?: string;
            state?: Record<string, unknown>;
          }>;
        };
      };
    };
  };
}

export interface MintMetadataHint {
  symbol?: string | null;
  name?: string | null;
  imageUrl?: string | null;
}

function toFiniteNum(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim()) {
    const parsed = Number(val.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function processProgramAccounts(
  accounts: RawParsedTokenAccount[],
  program: TokenProgramKind,
  metadataByMint: Record<string, MintMetadataHint>,
  out: {
    closeableAccounts: CloseableTokenAccount[];
    approvals: TokenApprovalItem[];
    totalReclaimableLamports: number;
    skippedUncloseableEmptyCount: number;
  }
) {
  for (const row of accounts) {
    const tokenAccount = typeof row.pubkey === "string" ? row.pubkey.trim() : "";
    const info = row.account?.data?.parsed?.info;
    if (!tokenAccount || !info) continue;

    const mint = typeof info.mint === "string" ? info.mint.trim() : "";
    if (!mint) continue;

    const owner = typeof info.owner === "string" ? info.owner.trim() : "";
    const state = typeof info.state === "string" ? info.state.trim().toLowerCase() : "initialized";
    const isFrozen = state === "frozen";
    const lamports =
      typeof row.account?.lamports === "number" && Number.isFinite(row.account.lamports)
        ? Math.max(0, Math.trunc(row.account.lamports))
        : 0;

    const tokenAmt = info.tokenAmount;
    const rawAmount = typeof tokenAmt?.amount === "string" ? tokenAmt.amount.trim() : "0";
    const decimals =
      typeof tokenAmt?.decimals === "number" && Number.isFinite(tokenAmt.decimals)
        ? Math.max(0, Math.trunc(tokenAmt.decimals))
        : 0;
    const currentUiAmount = toFiniteNum(tokenAmt?.uiAmount ?? tokenAmt?.uiAmountString);

    const meta = metadataByMint[mint];
    const symbol = meta?.symbol?.trim() || null;
    const name = meta?.name?.trim() || null;
    const imageUrl = meta?.imageUrl?.trim() || null;

    const hasExternalCloseAuthority = Boolean(
      info.closeAuthority &&
        typeof info.closeAuthority === "string" &&
        info.closeAuthority.trim() &&
        owner &&
        info.closeAuthority.trim() !== owner
    );

    const hasWithheldFees =
      Array.isArray(info.extensions) &&
      info.extensions.some(
        (ext) =>
          ext?.extension === "transferFeeAmount" &&
          typeof ext.state?.withheldAmount === "string" &&
          ext.state.withheldAmount.trim() !== "0"
      );

    if (rawAmount === "0") {
      if (
        !isFrozen &&
        !hasExternalCloseAuthority &&
        !hasWithheldFees &&
        state === "initialized" &&
        lamports > 0
      ) {
        out.totalReclaimableLamports += lamports;
        out.closeableAccounts.push({
          tokenAccount,
          mint,
          program,
          lamports,
          reclaimableSol: lamports / LAMPORTS_PER_SOL,
          symbol,
          name,
          imageUrl,
        });
      } else {
        out.skippedUncloseableEmptyCount++;
      }
    }

    const delegate = typeof info.delegate === "string" ? info.delegate.trim() : "";
    if (delegate.length >= 32) {
      const delAmt = info.delegatedAmount;
      const delegatedRawAmount =
        typeof delAmt?.amount === "string" && delAmt.amount.trim() ? delAmt.amount.trim() : "0";
      const delDecimals =
        typeof delAmt?.decimals === "number" && Number.isFinite(delAmt.decimals)
          ? Math.max(0, Math.trunc(delAmt.decimals))
          : decimals;
      const delegatedUiAmount = toFiniteNum(delAmt?.uiAmount ?? delAmt?.uiAmountString);
      const isUnlimited =
        delegatedRawAmount.length >= 16 ||
        (delegatedUiAmount >= 1_000_000 &&
          currentUiAmount > 0 &&
          delegatedUiAmount >= currentUiAmount * 100);

      out.approvals.push({
        tokenAccount,
        mint,
        program,
        delegate,
        delegatedRawAmount,
        delegatedUiAmount,
        currentUiAmount,
        decimals: delDecimals,
        isUnlimited,
        canRevoke: !isFrozen,
        symbol,
        name,
        imageUrl,
      });
    }
  }
}

/**
 * Identifies closeable 0-balance token accounts holding reclaimable Solana rent SOL
 * and active delegated token approvals across SPL Token and Token-2022 accounts.
 */
export function parseWalletHygieneAccounts(params: {
  splAccounts: RawParsedTokenAccount[];
  token2022Accounts: RawParsedTokenAccount[];
  metadataByMint?: Record<string, MintMetadataHint>;
}): WalletHygieneSummary {
  const metadataByMint = params.metadataByMint || {};
  const acc = {
    closeableAccounts: [] as CloseableTokenAccount[],
    approvals: [] as TokenApprovalItem[],
    totalReclaimableLamports: 0,
    skippedUncloseableEmptyCount: 0,
  };

  processProgramAccounts(params.splAccounts, "spl-token", metadataByMint, acc);
  processProgramAccounts(params.token2022Accounts, "token-2022", metadataByMint, acc);

  acc.closeableAccounts.sort((a, b) => b.lamports - a.lamports);
  acc.approvals.sort((a, b) => {
    if (a.isUnlimited !== b.isUnlimited) return a.isUnlimited ? -1 : 1;
    return b.delegatedUiAmount - a.delegatedUiAmount;
  });

  return {
    closeableAccounts: acc.closeableAccounts,
    totalReclaimableLamports: acc.totalReclaimableLamports,
    totalReclaimableSol: acc.totalReclaimableLamports / LAMPORTS_PER_SOL,
    skippedUncloseableEmptyCount: acc.skippedUncloseableEmptyCount,
    approvals: acc.approvals,
    activeApprovalCount: acc.approvals.length,
  };
}

/**
 * Splits targets into safe Solana transaction instruction batches.
 */
export const WSOL_WRAP_RESERVE_SOL = 0.005;
export const WSOL_EXISTING_ATA_RESERVE_SOL = 0.0025;

export interface WrapSolPlanInput {
  amountSol: number | string;
  nativeSolBalance: number;
  hasExistingWsolAta: boolean;
}

export interface WrapSolPlanResult {
  valid: boolean;
  lamports: number;
  maxWrappableSol: number;
  reserveSol: number;
  error: string | null;
}

export function computeWrapSolPlan({
  amountSol,
  nativeSolBalance,
  hasExistingWsolAta,
}: WrapSolPlanInput): WrapSolPlanResult {
  const reserveSol = hasExistingWsolAta
    ? WSOL_EXISTING_ATA_RESERVE_SOL
    : WSOL_WRAP_RESERVE_SOL;
  const reserveLamports = Math.round(reserveSol * LAMPORTS_PER_SOL);
  const nativeLamports =
    Number.isFinite(nativeSolBalance) && nativeSolBalance > 0
      ? Math.floor(nativeSolBalance * LAMPORTS_PER_SOL)
      : 0;
  const maxWrappableLamports = Math.max(0, nativeLamports - reserveLamports);
  const maxWrappableSol = maxWrappableLamports / LAMPORTS_PER_SOL;

  const parsedAmount =
    typeof amountSol === "number"
      ? amountSol
      : Number(String(amountSol).trim());

  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return {
      valid: false,
      lamports: 0,
      maxWrappableSol,
      reserveSol,
      error: "Enter a positive SOL amount to wrap.",
    };
  }

  const lamports = Math.round(parsedAmount * LAMPORTS_PER_SOL);
  if (!Number.isFinite(lamports) || lamports <= 0) {
    return {
      valid: false,
      lamports: 0,
      maxWrappableSol,
      reserveSol,
      error: "Amount is smaller than 1 lamport.",
    };
  }

  if (lamports > maxWrappableLamports) {
    return {
      valid: false,
      lamports: 0,
      maxWrappableSol,
      reserveSol,
      error:
        maxWrappableLamports <= 0
          ? `Insufficient SOL: keep at least ${reserveSol} SOL for network fees${hasExistingWsolAta ? "" : " & WSOL ATA rent"}.`
          : `Exceeds max wrappable ${maxWrappableSol.toFixed(4)} SOL (reserving ${reserveSol} SOL for fees${hasExistingWsolAta ? "" : " & ATA rent"}).`,
    };
  }

  return {
    valid: true,
    lamports,
    maxWrappableSol,
    reserveSol,
    error: null,
  };
}

export function chunkHygieneTargets<T>(items: T[], maxPerTx = 12): T[][] {
  const size = Math.max(1, Math.trunc(maxPerTx));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Extracts unique mints and owner-owned token account pubkeys from Solana
 * jsonParsed `getTransaction` responses (no indexed RPC required).
 */
export function extractWalletTokenHintsFromTransactions(
  ownerAddress: string,
  transactions: unknown[]
): { mints: string[]; tokenAccounts: string[] } {
  const mintSet = new Set<string>();
  const tokenAccountSet = new Set<string>();

  for (const tx of transactions) {
    if (!tx || typeof tx !== "object") continue;
    const rec = tx as Record<string, unknown>;
    const meta = rec.meta as Record<string, unknown> | undefined;
    const transaction = rec.transaction as Record<string, unknown> | undefined;
    const message = transaction?.message as Record<string, unknown> | undefined;
    const accountKeys = Array.isArray(message?.accountKeys) ? message.accountKeys : [];

    const pre = Array.isArray(meta?.preTokenBalances) ? meta.preTokenBalances : [];
    const post = Array.isArray(meta?.postTokenBalances) ? meta.postTokenBalances : [];

    for (const tb of [...pre, ...post]) {
      if (!tb || typeof tb !== "object") continue;
      const entry = tb as Record<string, unknown>;
      if (entry.owner !== ownerAddress) continue;

      if (typeof entry.mint === "string" && entry.mint.trim().length >= 32) {
        mintSet.add(entry.mint.trim());
      }

      if (typeof entry.accountIndex === "number" && entry.accountIndex >= 0) {
        const keyEntry = accountKeys[entry.accountIndex];
        let pubkey: string | null = null;
        if (typeof keyEntry === "string") {
          pubkey = keyEntry.trim();
        } else if (keyEntry && typeof keyEntry === "object") {
          const pk = (keyEntry as { pubkey?: unknown }).pubkey;
          if (typeof pk === "string") pubkey = pk.trim();
        }
        if (pubkey && pubkey.length >= 32) {
          tokenAccountSet.add(pubkey);
        }
      }
    }
  }

  return {
    mints: Array.from(mintSet),
    tokenAccounts: Array.from(tokenAccountSet),
  };
}
