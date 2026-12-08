export interface HolderChartPoint {
  timestamp: string;
  count: number;
}

export interface HolderGrowthSummary {
  points: HolderChartPoint[];
  latestCount: number | null;
  startCount: number | null;
  deltaCount: number | null;
  deltaPct: number | null;
  trend: "growing" | "shrinking" | "flat" | "unknown";
  headline: string;
}

export interface TopTraderRow {
  address: string;
  label: string | null;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  totalBuyUsd: number | null;
  totalSellUsd: number | null;
  avgBuyPriceUsd: number | null;
  avgSellPriceUsd: number | null;
  totalBuyCount: number;
  totalSellCount: number;
  explorerUrl: string;
}

export interface SmartMoneySummary {
  traders: TopTraderRow[];
  totalRealizedUsd: number;
  totalUnrealizedUsd: number;
  activeHoldingCount: number;
  headline: string;
  tone: "green" | "amber" | "neutral";
}

export interface TokenOnchainIntelResponse {
  mint: string;
  updatedAt: string;
  holderGrowth: HolderGrowthSummary;
  smartMoney: SmartMoneySummary;
}

function toFiniteNum(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function toNonNegInt(value: unknown): number {
  const num = toFiniteNum(value);
  if (num === null || num < 0) return 0;
  return Math.trunc(num);
}

export function parseHoldersChartPayload(raw: unknown): HolderGrowthSummary {
  const empty: HolderGrowthSummary = {
    points: [],
    latestCount: null,
    startCount: null,
    deltaCount: null,
    deltaPct: null,
    trend: "unknown",
    headline: "Historical holder timeline unavailable for this token.",
  };

  if (!raw || typeof raw !== "object") return empty;
  const data = (raw as { data?: unknown }).data;
  if (!data || typeof data !== "object") return empty;
  const attributes = (data as { attributes?: unknown }).attributes;
  if (!attributes || typeof attributes !== "object") return empty;

  const attr = attributes as Record<string, unknown>;
  const rawList = Array.isArray(attr.token_holders_list)
    ? attr.token_holders_list
    : Array.isArray(attr.history)
    ? attr.history
    : [];

  const parsedMap = new Map<number, HolderChartPoint>();
  for (const tuple of rawList) {
    if (!Array.isArray(tuple) || tuple.length < 2) continue;
    const rawTs = tuple[0];
    const rawCount = toFiniteNum(tuple[1]);
    if (rawCount === null || rawCount < 0) continue;

    let tsMs = NaN;
    if (typeof rawTs === "string") {
      tsMs = Date.parse(rawTs);
    } else if (typeof rawTs === "number" && Number.isFinite(rawTs)) {
      tsMs = rawTs < 1e12 ? rawTs * 1000 : rawTs;
    }
    if (!Number.isFinite(tsMs)) continue;

    parsedMap.set(tsMs, {
      timestamp: new Date(tsMs).toISOString(),
      count: Math.round(rawCount),
    });
  }

  const sortedTs = Array.from(parsedMap.keys()).sort((a, b) => a - b);
  const points = sortedTs.map((ts) => parsedMap.get(ts)!);

  if (points.length === 0) return empty;
  if (points.length === 1) {
    return {
      points,
      latestCount: points[0].count,
      startCount: points[0].count,
      deltaCount: null,
      deltaPct: null,
      trend: "unknown",
      headline: "Historical holder timeline unavailable for this token.",
    };
  }

  const startCount = points[0].count;
  const latestCount = points[points.length - 1].count;
  const deltaCount = latestCount - startCount;
  const deltaPct = startCount > 0 ? (deltaCount / startCount) * 100 : null;

  let trend: HolderGrowthSummary["trend"] = "flat";
  let headline = "Holder count stayed steady over the past 30d.";

  if (deltaPct !== null && deltaPct >= 2) {
    trend = "growing";
    headline = `Holders grew +${deltaPct.toFixed(1)}% over 30d — wallets are accumulating.`;
  } else if (deltaPct !== null && deltaPct <= -2) {
    trend = "shrinking";
    headline = `Holders fell ${deltaPct.toFixed(1)}% over 30d — wallets are exiting.`;
  }

  return {
    points,
    latestCount,
    startCount,
    deltaCount,
    deltaPct,
    trend,
    headline,
  };
}

export function parseTopTradersPayload(
  raw: unknown,
  limit = 8
): SmartMoneySummary {
  const empty: SmartMoneySummary = {
    traders: [],
    totalRealizedUsd: 0,
    totalUnrealizedUsd: 0,
    activeHoldingCount: 0,
    headline: "No CoinGecko top-trader PnL history indexed for this token yet.",
    tone: "neutral",
  };

  if (!raw || typeof raw !== "object") return empty;
  const data = (raw as { data?: unknown }).data;
  if (!data || typeof data !== "object") return empty;
  const attributes = (data as { attributes?: unknown }).attributes;
  if (!attributes || typeof attributes !== "object") return empty;

  const rawTraders = (attributes as { traders?: unknown }).traders;
  if (!Array.isArray(rawTraders)) return empty;

  const traders: TopTraderRow[] = [];
  let totalRealizedUsd = 0;
  let totalUnrealizedUsd = 0;
  let activeHoldingCount = 0;

  for (const item of rawTraders) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const address = typeof rec.address === "string" ? rec.address.trim() : "";
    if (!address) continue;

    const realizedPnlUsd = toFiniteNum(rec.realized_pnl_usd);
    const unrealizedPnlUsd = toFiniteNum(rec.unrealized_pnl_usd);
    const tokenBalance = toFiniteNum(rec.token_balance);

    if (realizedPnlUsd !== null) totalRealizedUsd += realizedPnlUsd;
    if (unrealizedPnlUsd !== null) totalUnrealizedUsd += unrealizedPnlUsd;

    const hasActiveHolding =
      (tokenBalance !== null && tokenBalance > 0) ||
      (unrealizedPnlUsd !== null && unrealizedPnlUsd !== 0);
    if (hasActiveHolding) {
      activeHoldingCount++;
    }

    if (traders.length < Math.max(1, limit)) {
      const label =
        typeof rec.name === "string" && rec.name.trim()
          ? rec.name.trim()
          : typeof rec.label === "string" && rec.label.trim()
          ? rec.label.trim()
          : null;
      const explorerUrl =
        typeof rec.explorer_url === "string" && rec.explorer_url.trim()
          ? rec.explorer_url.trim()
          : `https://solscan.io/account/${address}`;

      traders.push({
        address,
        label,
        realizedPnlUsd,
        unrealizedPnlUsd,
        totalBuyUsd: toFiniteNum(rec.total_buy_usd),
        totalSellUsd: toFiniteNum(rec.total_sell_usd),
        avgBuyPriceUsd: toFiniteNum(rec.average_buy_price_usd),
        avgSellPriceUsd: toFiniteNum(rec.average_sell_price_usd),
        totalBuyCount: toNonNegInt(rec.total_buy_count),
        totalSellCount: toNonNegInt(rec.total_sell_count),
        explorerUrl,
      });
    }
  }

  if (traders.length === 0) return empty;

  let headline = "Top wallets show active two-way trading on Solana DEXs.";
  let tone: SmartMoneySummary["tone"] = "neutral";

  if (
    activeHoldingCount >= Math.ceil(traders.length * 0.4) &&
    totalUnrealizedUsd > 0
  ) {
    headline = "Top traders still hold active positions alongside realized gains.";
    tone = "green";
  } else if (totalRealizedUsd > 0 && activeHoldingCount === 0) {
    headline = "Top profitable wallets have largely realized gains and exited.";
    tone = "amber";
  }

  return {
    traders,
    totalRealizedUsd,
    totalUnrealizedUsd,
    activeHoldingCount,
    headline,
    tone,
  };
}
