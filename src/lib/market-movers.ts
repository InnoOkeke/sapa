export type MoverDuration = "1h" | "24h" | "7d";

export interface MarketMoverItem {
  coinId: string;
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  marketCapRank: number | null;
  priceUsd: number;
  volume24hUsd: number | null;
  changePct: number;
  duration: MoverDuration;
}

export interface MarketMoversResponse {
  duration: MoverDuration;
  gainers: MarketMoverItem[];
  losers: MarketMoverItem[];
  updatedAt: string;
}

const CHANGE_FIELD_BY_DURATION: Record<MoverDuration, string> = {
  "1h": "usd_1h_change",
  "24h": "usd_24h_change",
  "7d": "usd_7d_change",
};

/**
 * Normalizes query parameter duration into supported CoinGecko mover windows.
 */
export function parseMoverDuration(raw?: string | null): MoverDuration {
  if (raw === "1h" || raw === "24h" || raw === "7d") {
    return raw;
  }
  return "24h";
}

function toFiniteNum(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function extractMoverRows(
  raw: unknown,
  key: "top_gainers" | "top_losers",
  solanaMintByCoinId: Record<string, string>,
  duration: MoverDuration,
  direction: "gainer" | "loser",
  minVolumeUsd = 0
): MarketMoverItem[] {
  if (!raw || typeof raw !== "object") return [];
  const rows = (raw as Record<string, unknown>)[key];
  if (!Array.isArray(rows)) return [];

  const changeField = CHANGE_FIELD_BY_DURATION[duration];
  const out: MarketMoverItem[] = [];

  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const coinId = typeof rec.id === "string" ? rec.id.trim() : "";
    if (!coinId) continue;

    const mint = solanaMintByCoinId[coinId];
    if (!mint) continue;

    const priceUsd = toFiniteNum(rec.usd);
    if (priceUsd === null || priceUsd <= 0) continue;

    const changePct = toFiniteNum(rec[changeField]);
    if (changePct === null) continue;
    if (direction === "gainer" && changePct <= 0) continue;
    if (direction === "loser" && changePct >= 0) continue;

    const volume24hUsd = toFiniteNum(rec.usd_24h_vol);
    if (minVolumeUsd > 0 && (volume24hUsd === null || volume24hUsd < minVolumeUsd)) {
      continue;
    }

    const symbolRaw = typeof rec.symbol === "string" ? rec.symbol.trim() : "";
    const nameRaw = typeof rec.name === "string" ? rec.name.trim() : "";
    const rankRaw = toFiniteNum(rec.market_cap_rank);

    out.push({
      coinId,
      mint,
      symbol: (symbolRaw || coinId).toUpperCase(),
      name: nameRaw || symbolRaw || coinId,
      imageUrl: typeof rec.image === "string" && rec.image.trim() ? rec.image.trim() : null,
      marketCapRank: rankRaw !== null && rankRaw > 0 ? Math.trunc(rankRaw) : null,
      priceUsd,
      volume24hUsd,
      changePct,
      duration,
    });
  }

  return out;
}

function mergeMovers(
  primary: MarketMoverItem[],
  fallback: MarketMoverItem[],
  direction: "gainer" | "loser",
  limit: number
): MarketMoverItem[] {
  const seenMints = new Set<string>();
  const combined: MarketMoverItem[] = [];

  for (const item of [...primary, ...fallback]) {
    if (seenMints.has(item.mint)) continue;
    seenMints.add(item.mint);
    combined.push(item);
  }

  combined.sort((a, b) =>
    direction === "gainer" ? b.changePct - a.changePct : a.changePct - b.changePct
  );

  return combined.slice(0, Math.max(1, limit));
}

/**
 * Filters CoinGecko `/coins/top_gainers_losers` payloads to Solana-tradable mints
 * with optional fallback merging and liquidity/volume floor.
 */
export function buildSolanaMoversList(params: {
  primaryRaw: unknown;
  fallbackRaw?: unknown;
  solanaMintByCoinId: Record<string, string>;
  duration: MoverDuration;
  minFallbackVolumeUsd?: number;
  limit?: number;
}): { gainers: MarketMoverItem[]; losers: MarketMoverItem[] } {
  const limit = params.limit ?? 12;
  const minFallbackVol = params.minFallbackVolumeUsd ?? 50_000;

  const primaryGainers = extractMoverRows(
    params.primaryRaw,
    "top_gainers",
    params.solanaMintByCoinId,
    params.duration,
    "gainer"
  );
  const primaryLosers = extractMoverRows(
    params.primaryRaw,
    "top_losers",
    params.solanaMintByCoinId,
    params.duration,
    "loser"
  );

  const fallbackGainers =
    params.fallbackRaw && primaryGainers.length < limit
      ? extractMoverRows(
          params.fallbackRaw,
          "top_gainers",
          params.solanaMintByCoinId,
          params.duration,
          "gainer",
          minFallbackVol
        )
      : [];
  const fallbackLosers =
    params.fallbackRaw && primaryLosers.length < limit
      ? extractMoverRows(
          params.fallbackRaw,
          "top_losers",
          params.solanaMintByCoinId,
          params.duration,
          "loser",
          minFallbackVol
        )
      : [];

  return {
    gainers: mergeMovers(primaryGainers, fallbackGainers, "gainer", limit),
    losers: mergeMovers(primaryLosers, fallbackLosers, "loser", limit),
  };
}
