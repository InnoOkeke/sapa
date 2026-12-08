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

export interface WhaleTradeRow {
  id: string;
  kind: "buy" | "sell";
  volumeUsd: number;
  tokenAmount: number | null;
  priceUsd: number | null;
  dex: string | null;
  maker: string;
  txHash: string;
  timestamp: string;
  txUrl: string;
  makerUrl: string;
}

export interface WhaleTradesSummary {
  trades: WhaleTradeRow[];
  minUsdThreshold: number;
  buyCount: number;
  sellCount: number;
  buyVolumeUsd: number;
  sellVolumeUsd: number;
  buySharePct: number | null;
  headline: string;
  tone: "green" | "red" | "neutral";
}

export interface TokenOnchainIntelResponse {
  mint: string;
  updatedAt: string;
  holderGrowth: HolderGrowthSummary;
  smartMoney: SmartMoneySummary;
  whaleTrades: WhaleTradesSummary;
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

/**
 * Parses CoinGecko `/onchain/networks/solana/tokens/{mint}/trades` into
 * normalized whale swaps and buy/sell pressure metrics.
 */
export function parseTokenWhaleTradesPayload(
  raw: unknown,
  mint: string,
  minUsdThreshold: number,
  limit = 10
): WhaleTradesSummary {
  const empty: WhaleTradesSummary = {
    trades: [],
    minUsdThreshold,
    buyCount: 0,
    sellCount: 0,
    buyVolumeUsd: 0,
    sellVolumeUsd: 0,
    buySharePct: null,
    headline: "No recent whale-sized swaps indexed for this token.",
    tone: "neutral",
  };

  if (!raw || typeof raw !== "object") return empty;
  const rawList = (raw as { data?: unknown }).data;
  if (!Array.isArray(rawList)) return empty;

  const parsed: Array<WhaleTradeRow & { tsMs: number }> = [];
  let buyCount = 0;
  let sellCount = 0;
  let buyVolumeUsd = 0;
  let sellVolumeUsd = 0;

  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const id = typeof (item as { id?: unknown }).id === "string" ? (item as { id: string }).id : "";
    const attr = (item as { attributes?: unknown }).attributes;
    if (!attr || typeof attr !== "object") continue;
    const rec = attr as Record<string, unknown>;

    if (rec.is_anomalous === true) continue;

    const kindRaw = typeof rec.kind === "string" ? rec.kind.trim().toLowerCase() : "";
    if (kindRaw !== "buy" && kindRaw !== "sell") continue;

    const txHash = typeof rec.tx_hash === "string" ? rec.tx_hash.trim() : "";
    if (!txHash) continue;

    const volumeUsd = toFiniteNum(rec.volume_in_usd);
    if (volumeUsd === null || volumeUsd <= 0) continue;

    const fromAddress =
      typeof rec.from_token_address === "string" ? rec.from_token_address.trim() : "";
    const toAddress =
      typeof rec.to_token_address === "string" ? rec.to_token_address.trim() : "";

    let tokenAmount: number | null = null;
    let priceUsd: number | null = null;
    if (fromAddress === mint) {
      tokenAmount = toFiniteNum(rec.from_token_amount);
      priceUsd = toFiniteNum(rec.price_from_in_usd);
    } else if (toAddress === mint) {
      tokenAmount = toFiniteNum(rec.to_token_amount);
      priceUsd = toFiniteNum(rec.price_to_in_usd);
    }

    const maker =
      typeof rec.tx_from_address === "string" && rec.tx_from_address.trim()
        ? rec.tx_from_address.trim()
        : "";
    const dex =
      typeof rec.pool_dex === "string" && rec.pool_dex.trim()
        ? rec.pool_dex.trim()
        : null;

    const rawTimestamp =
      typeof rec.block_timestamp === "string" && rec.block_timestamp.trim()
        ? rec.block_timestamp.trim()
        : "";
    const parsedMs = rawTimestamp ? Date.parse(rawTimestamp) : NaN;
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : 0;
    const timestamp = Number.isFinite(parsedMs)
      ? new Date(parsedMs).toISOString()
      : new Date(0).toISOString();

    if (kindRaw === "buy") {
      buyCount++;
      buyVolumeUsd += volumeUsd;
    } else {
      sellCount++;
      sellVolumeUsd += volumeUsd;
    }

    parsed.push({
      id: id || `${txHash}-${parsed.length}`,
      kind: kindRaw,
      volumeUsd,
      tokenAmount,
      priceUsd,
      dex,
      maker,
      txHash,
      timestamp,
      txUrl: `https://solscan.io/tx/${txHash}`,
      makerUrl: `https://solscan.io/account/${maker || txHash}`,
      tsMs,
    });
  }

  if (parsed.length === 0) return empty;

  parsed.sort((a, b) => b.tsMs - a.tsMs);
  const trades: WhaleTradeRow[] = parsed.slice(0, Math.max(1, limit)).map((item) => ({
    id: item.id,
    kind: item.kind,
    volumeUsd: item.volumeUsd,
    tokenAmount: item.tokenAmount,
    priceUsd: item.priceUsd,
    dex: item.dex,
    maker: item.maker,
    txHash: item.txHash,
    timestamp: item.timestamp,
    txUrl: item.txUrl,
    makerUrl: item.makerUrl,
  }));

  const totalVolume = buyVolumeUsd + sellVolumeUsd;
  const buySharePct = totalVolume > 0 ? (buyVolumeUsd / totalVolume) * 100 : null;
  const totalCount = buyCount + sellCount;
  const thresholdLabel = minUsdThreshold >= 1000 ? `$${Math.round(minUsdThreshold / 1000)}K+` : `$${minUsdThreshold}+`;

  let tone: WhaleTradesSummary["tone"] = "neutral";
  let headline = empty.headline;
  if (buySharePct !== null) {
    if (buySharePct >= 60) {
      tone = "green";
      headline = `Whales are net buying (${Math.round(buySharePct)}% buy volume across ${totalCount} ${thresholdLabel} trades).`;
    } else if (buySharePct <= 40) {
      tone = "red";
      headline = `Whales are net selling (${Math.round(100 - buySharePct)}% sell volume across ${totalCount} ${thresholdLabel} trades).`;
    } else {
      tone = "neutral";
      headline = `Whale flow is balanced (${Math.round(buySharePct)}% buy vs ${Math.round(100 - buySharePct)}% sell across ${totalCount} ${thresholdLabel} trades).`;
    }
  }

  return {
    trades,
    minUsdThreshold,
    buyCount,
    sellCount,
    buyVolumeUsd,
    sellVolumeUsd,
    buySharePct,
    headline,
    tone,
  };
}
