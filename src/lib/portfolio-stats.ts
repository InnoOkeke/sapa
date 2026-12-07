export interface HoldingPnl {
  realizedUsd: number | null;
  unrealizedUsd: number | null;
  avgBuyPriceUsd: number | null;
  avgSellPriceUsd: number | null;
  costBasisUsd: number | null;
  unrealizedPct: number | null;
  totalBuyCount: number;
  totalSellCount: number;
}

export type PortfolioHistoryRange = "24h" | "7d" | "30d";

export interface PortfolioHistoryPoint {
  timestamp: string;
  totalUsd: number;
  stocksUsd: number;
  cryptoUsd: number;
  stableUsd: number;
}

export interface PortfolioHistoryResponse {
  walletAddress: string;
  range: PortfolioHistoryRange;
  points: PortfolioHistoryPoint[];
  firstUsd: number | null;
  latestUsd: number | null;
  changeUsd: number | null;
  changePct: number | null;
  highUsd: number | null;
  lowUsd: number | null;
  snapshotCount: number;
}

function toFiniteNum(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toNonNegInt(value: unknown): number {
  const num = toFiniteNum(value);
  if (num === null || num < 0) return 0;
  return Math.trunc(num);
}

export function parsePortfolioRange(input: string | null): PortfolioHistoryRange {
  if (input === "24h" || input === "7d" || input === "30d") {
    return input;
  }
  return "7d";
}

export function getRangeCutoffMs(
  range: PortfolioHistoryRange,
  nowMs: number = Date.now()
): number {
  const hourMs = 60 * 60 * 1000;
  if (range === "24h") return nowMs - 24 * hourMs;
  if (range === "30d") return nowMs - 30 * 24 * hourMs;
  return nowMs - 7 * 24 * hourMs;
}

export function parseWalletPnlPayload(raw: unknown): {
  realizedUsd: number;
  unrealizedUsd: number;
  totalTokensTracked: number;
  tokenPnlByMint: Record<string, HoldingPnl>;
} {
  const empty = {
    realizedUsd: 0,
    unrealizedUsd: 0,
    totalTokensTracked: 0,
    tokenPnlByMint: {} as Record<string, HoldingPnl>,
  };

  if (!raw || typeof raw !== "object") return empty;
  const data = (raw as { data?: unknown }).data;
  if (!data || typeof data !== "object") return empty;
  const attributes = (data as { attributes?: unknown }).attributes;
  if (!attributes || typeof attributes !== "object") return empty;

  const attr = attributes as Record<string, unknown>;
  const realizedUsd = toFiniteNum(attr.total_realized_pnl_usd) ?? 0;
  const unrealizedUsd = toFiniteNum(attr.total_unrealized_pnl_usd) ?? 0;
  const totalTokensTracked = toNonNegInt(attr.total_tokens);

  const rawStats = Array.isArray(attr.token_stats)
    ? attr.token_stats
    : Array.isArray(attr.tokens)
    ? attr.tokens
    : [];

  const tokenPnlByMint: Record<string, HoldingPnl> = {};
  for (const item of rawStats) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const rawAddr =
      typeof rec.address === "string"
        ? rec.address.trim()
        : typeof rec.token_address === "string"
        ? rec.token_address.trim()
        : "";
    if (!rawAddr) continue;

    tokenPnlByMint[rawAddr] = {
      realizedUsd: toFiniteNum(rec.realized_pnl_usd),
      unrealizedUsd: toFiniteNum(rec.unrealized_pnl_usd),
      avgBuyPriceUsd: toFiniteNum(rec.average_buy_price_usd),
      avgSellPriceUsd: toFiniteNum(rec.average_sell_price_usd),
      costBasisUsd: null,
      unrealizedPct: null,
      totalBuyCount: toNonNegInt(rec.total_buy_count),
      totalSellCount: toNonNegInt(rec.total_sell_count),
    };
  }

  return {
    realizedUsd,
    unrealizedUsd,
    totalTokensTracked,
    tokenPnlByMint,
  };
}

export function computeHoldingPnlWithContext(
  rawPnl: HoldingPnl | undefined,
  uiAmount: number,
  currentPriceUsd: number | null
): HoldingPnl | null {
  if (!rawPnl) return null;
  if (
    rawPnl.realizedUsd === null &&
    rawPnl.unrealizedUsd === null &&
    rawPnl.avgBuyPriceUsd === null
  ) {
    return null;
  }

  const costBasisUsd =
    rawPnl.avgBuyPriceUsd !== null && rawPnl.avgBuyPriceUsd > 0 && uiAmount > 0
      ? rawPnl.avgBuyPriceUsd * uiAmount
      : null;

  let unrealizedPct: number | null = null;
  if (rawPnl.unrealizedUsd !== null && costBasisUsd !== null && costBasisUsd > 0) {
    unrealizedPct = (rawPnl.unrealizedUsd / costBasisUsd) * 100;
  } else if (
    rawPnl.avgBuyPriceUsd !== null &&
    rawPnl.avgBuyPriceUsd > 0 &&
    currentPriceUsd !== null
  ) {
    unrealizedPct = ((currentPriceUsd - rawPnl.avgBuyPriceUsd) / rawPnl.avgBuyPriceUsd) * 100;
  }

  return {
    ...rawPnl,
    costBasisUsd,
    unrealizedPct,
  };
}

export function downsampleHistoryPoints(
  points: PortfolioHistoryPoint[],
  maxPoints = 120
): PortfolioHistoryPoint[] {
  if (maxPoints < 2 || points.length <= maxPoints) {
    return points;
  }
  const result: PortfolioHistoryPoint[] = [];
  const lastIndex = points.length - 1;
  const step = lastIndex / (maxPoints - 1);
  let lastPickedIdx = -1;

  for (let i = 0; i < maxPoints - 1; i++) {
    const idx = Math.min(lastIndex - 1, Math.round(i * step));
    if (idx !== lastPickedIdx) {
      result.push(points[idx]);
      lastPickedIdx = idx;
    }
  }
  result.push(points[lastIndex]);
  return result;
}

export function computePortfolioHistoryStats(points: PortfolioHistoryPoint[]): {
  firstUsd: number | null;
  latestUsd: number | null;
  changeUsd: number | null;
  changePct: number | null;
  highUsd: number | null;
  lowUsd: number | null;
} {
  if (points.length === 0) {
    return {
      firstUsd: null,
      latestUsd: null,
      changeUsd: null,
      changePct: null,
      highUsd: null,
      lowUsd: null,
    };
  }

  const firstUsd = points[0].totalUsd;
  const latestUsd = points[points.length - 1].totalUsd;
  let highUsd = points[0].totalUsd;
  let lowUsd = points[0].totalUsd;

  for (let i = 1; i < points.length; i++) {
    if (points[i].totalUsd > highUsd) highUsd = points[i].totalUsd;
    if (points[i].totalUsd < lowUsd) lowUsd = points[i].totalUsd;
  }

  if (points.length < 2) {
    return {
      firstUsd,
      latestUsd,
      changeUsd: null,
      changePct: null,
      highUsd,
      lowUsd,
    };
  }

  const changeUsd = latestUsd - firstUsd;
  const changePct = firstUsd > 0 ? (changeUsd / firstUsd) * 100 : null;

  return {
    firstUsd,
    latestUsd,
    changeUsd,
    changePct,
    highUsd,
    lowUsd,
  };
}

export function computeAllocationPcts(
  totalUsd: number,
  stocksUsd: number,
  stableUsd: number,
  cryptoUsd: number
): { stocksPct: number; stablePct: number; cryptoPct: number } {
  if (!Number.isFinite(totalUsd) || totalUsd <= 0) {
    return { stocksPct: 0, stablePct: 0, cryptoPct: 0 };
  }

  const safeStocks = Math.max(0, stocksUsd);
  const safeStable = Math.max(0, stableUsd);
  const safeCrypto = Math.max(0, cryptoUsd);
  const denom = safeStocks + safeStable + safeCrypto || totalUsd;

  const stocksPct = Math.round((safeStocks / denom) * 100);
  const stablePct = Math.round((safeStable / denom) * 100);
  const cryptoPct = Math.max(0, 100 - stocksPct - stablePct);

  return { stocksPct, stablePct, cryptoPct };
}

export interface BuildDailyMoneyNoteParams {
  dateLabel: string;
  headline: string;
  details: string;
  totalUsd: number;
  stocksUsd: number;
  stableUsd: number;
  cryptoUsd: number;
  change24hUsd: number;
  change24hPct: number | null;
  realizedUsd: number;
  unrealizedUsd: number;
  tradesLast24h: number;
  topMoverSymbol: string | null;
  topMoverChange24hPct: number | null;
  currencyCode: string;
  formatAmount: (usd: number) => string;
  hideBalances: boolean;
}

export function buildDailyMoneyNoteText(params: BuildDailyMoneyNoteParams): string {
  const {
    dateLabel,
    headline,
    details,
    totalUsd,
    stocksUsd,
    stableUsd,
    cryptoUsd,
    change24hUsd,
    change24hPct,
    realizedUsd,
    unrealizedUsd,
    tradesLast24h,
    topMoverSymbol,
    topMoverChange24hPct,
    currencyCode,
    formatAmount,
    hideBalances,
  } = params;

  const pctMove =
    change24hPct !== null
      ? `${change24hPct >= 0 ? "+" : ""}${change24hPct.toFixed(2)}%`
      : "0.00%";
  const topMoverLine =
    topMoverSymbol && topMoverChange24hPct !== null
      ? `Top Mover: ${topMoverSymbol} (${topMoverChange24hPct >= 0 ? "+" : ""}${topMoverChange24hPct.toFixed(2)}%)`
      : null;
  const alloc = computeAllocationPcts(totalUsd, stocksUsd, stableUsd, cryptoUsd);

  if (hideBalances) {
    const cleanDetails = details.includes("$")
      ? `Mix: Stocks ${alloc.stocksPct}% · Cash ${alloc.stablePct}% · Crypto ${alloc.cryptoPct}%`
      : details;
    const lines = [
      `SAPA Daily Money Note (${dateLabel})`,
      headline,
      cleanDetails,
      `24h Move: ${pctMove}`,
      topMoverLine,
      `Swaps (24h): ${tradesLast24h}`,
      `https://sapa.inno-okeke.workers.dev`,
    ].filter(Boolean);
    return lines.join("\n");
  }

  const moveFiat = `${change24hUsd >= 0 ? "+" : ""}${formatAmount(change24hUsd)}`;
  const unrealizedFiat = `${unrealizedUsd >= 0 ? "+" : ""}${formatAmount(unrealizedUsd)}`;
  const realizedFiat = `${realizedUsd >= 0 ? "+" : ""}${formatAmount(realizedUsd)}`;

  const lines = [
    `SAPA Daily Money Note (${dateLabel})`,
    headline,
    details,
    `Pocket Value (${currencyCode}): ${formatAmount(totalUsd)}`,
    `24h Move: ${moveFiat} (${pctMove})`,
    `Unrealized PnL: ${unrealizedFiat} | Realized PnL: ${realizedFiat}`,
    topMoverLine,
    `Swaps (24h): ${tradesLast24h}`,
    `https://sapa.inno-okeke.workers.dev`,
  ].filter(Boolean);

  return lines.join("\n");
}
