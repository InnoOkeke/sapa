export type UsMarketSession =
  | "open"
  | "pre_market"
  | "after_hours"
  | "overnight"
  | "weekend";

export interface UsMarketStatus {
  session: UsMarketSession;
  isRegularOpen: boolean;
  label: string;
  shortLabel: string;
  tone: "green" | "amber" | "neutral";
  detail: string;
  etTimeLabel: string;
}

export interface StockPegEvaluation {
  onchainPriceUsd: number | null;
  referencePriceUsd: number | null;
  diffUsd: number | null;
  spreadPct: number | null;
  status: "tight" | "moderate" | "wide" | "unknown";
  label: string;
  tone: "green" | "amber" | "red" | "neutral";
  explanation: string;
}

export type MarketTimeframeKey = "m5" | "h1" | "h6" | "h24";

export type TokenSortKey =
  | "default"
  | "change_desc"
  | "change_asc"
  | "volume_desc"
  | "liquidity_desc"
  | "newest";

export type TokenMinLiquidity = 0 | 10000 | 50000 | 250000;

export interface TokenFilterOptions {
  query: string;
  minLiquidityUsd: TokenMinLiquidity;
  verifiedOnly: boolean;
  maxAgeHours: number | null;
  nowMs?: number;
}

export type StockSortKey =
  | "default"
  | "change_desc"
  | "change_asc"
  | "mcap_desc"
  | "spread_asc"
  | "liquidity_desc";

export type CommoditySortKey =
  | "default"
  | "change_desc"
  | "change_asc"
  | "volume_desc"
  | "liquidity_desc";

export function getUsMarketStatus(now: Date = new Date()): UsMarketStatus {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const weekday = parts.find((p) => p.type === "weekday")?.value || "Mon";
  const rawHour = Number(parts.find((p) => p.type === "hour")?.value || "0");
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === "minute")?.value || "0");

  const hour12 = hour % 12 || 12;
  const ampm = hour >= 12 ? "PM" : "AM";
  const etTimeLabel = `${hour12}:${String(minute).padStart(2, "0")} ${ampm} ET`;
  const minutesSinceMidnight = hour * 60 + minute;

  if (weekday === "Sat" || weekday === "Sun") {
    return {
      session: "weekend",
      isRegularOpen: false,
      label: "US Market Closed (Weekend)",
      shortLabel: "Weekend · 24/7 Onchain",
      tone: "amber",
      detail:
        "NYSE & Nasdaq are closed for the weekend. Solana RWA pools trade 24/7; wider peg spreads are normal until Monday 9:30 AM ET.",
      etTimeLabel,
    };
  }

  if (minutesSinceMidnight >= 570 && minutesSinceMidnight < 960) {
    return {
      session: "open",
      isRegularOpen: true,
      label: "US Market Open",
      shortLabel: "US Market Open",
      tone: "green",
      detail:
        "NYSE & Nasdaq regular session active (9:30 AM – 4:00 PM ET). Onchain stock pegs are typically tightest now.",
      etTimeLabel,
    };
  }

  if (minutesSinceMidnight >= 240 && minutesSinceMidnight < 570) {
    return {
      session: "pre_market",
      isRegularOpen: false,
      label: "US Pre-Market",
      shortLabel: "Pre-Market · 24/7 Onchain",
      tone: "amber",
      detail:
        "Pre-market session before 9:30 AM ET open. Solana DEX pools trade 24/7 with live price discovery.",
      etTimeLabel,
    };
  }

  if (minutesSinceMidnight >= 960 && minutesSinceMidnight < 1200) {
    return {
      session: "after_hours",
      isRegularOpen: false,
      label: "US After-Hours",
      shortLabel: "After-Hours · 24/7 Onchain",
      tone: "amber",
      detail:
        "Wall Street regular session closed at 4:00 PM ET. Extended hours & 24/7 Solana pools remain active.",
      etTimeLabel,
    };
  }

  return {
    session: "overnight",
    isRegularOpen: false,
    label: "US Market Overnight",
    shortLabel: "Overnight · 24/7 Onchain",
    tone: "neutral",
    detail:
      "Wall Street is closed overnight. Solana tokenized stocks trade 24/7; check peg spread before swapping.",
    etTimeLabel,
  };
}

export function evaluateStockPeg(params: {
  onchainPriceUsd: number | null;
  referencePriceUsd: number | null;
  spreadPct: number | null;
  symbol: string;
  referenceSymbol: string;
  marketSession: UsMarketSession;
}): StockPegEvaluation {
  const {
    onchainPriceUsd,
    referencePriceUsd,
    spreadPct,
    symbol,
    referenceSymbol,
    marketSession,
  } = params;

  if (
    onchainPriceUsd === null ||
    referencePriceUsd === null ||
    !Number.isFinite(onchainPriceUsd) ||
    !Number.isFinite(referencePriceUsd) ||
    referencePriceUsd <= 0
  ) {
    return {
      onchainPriceUsd,
      referencePriceUsd,
      diffUsd: null,
      spreadPct: null,
      status: "unknown",
      label: "Reference Unavailable",
      tone: "neutral",
      explanation: "Live real-world reference quote is temporarily unavailable.",
    };
  }

  const diffUsd = onchainPriceUsd - referencePriceUsd;
  const pct =
    spreadPct !== null && Number.isFinite(spreadPct)
      ? spreadPct
      : (diffUsd / referencePriceUsd) * 100;
  const absPct = Math.abs(pct);
  const direction = pct >= 0 ? "premium" : "discount";

  let status: StockPegEvaluation["status"] = "wide";
  let label = pct >= 0 ? "Wide Premium" : "Wide Discount";
  let tone: StockPegEvaluation["tone"] = "red";

  if (absPct <= 0.5) {
    status = "tight";
    label = "Tight Peg";
    tone = "green";
  } else if (absPct <= 1.5) {
    status = "moderate";
    label = pct >= 0 ? "Mild Premium" : "Mild Discount";
    tone = "amber";
  }

  const sessionContext =
    marketSession === "open"
      ? "US markets are open, so arbitrage keeps onchain pricing closely anchored."
      : "US regular trading is currently closed, so onchain pricing reflects 24/7 Solana liquidity and demand.";

  return {
    onchainPriceUsd,
    referencePriceUsd,
    diffUsd,
    spreadPct: pct,
    status,
    label,
    tone,
    explanation: `${symbol} trades at a ${absPct.toFixed(2)}% ${direction} to ${referenceSymbol}. ${sessionContext}`,
  };
}

function compareNullableDesc(a: number | null | undefined, b: number | null | undefined): number {
  const aValid = typeof a === "number" && Number.isFinite(a);
  const bValid = typeof b === "number" && Number.isFinite(b);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;
  return b - a;
}

function compareNullableAsc(a: number | null | undefined, b: number | null | undefined): number {
  const aValid = typeof a === "number" && Number.isFinite(a);
  const bValid = typeof b === "number" && Number.isFinite(b);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;
  return a - b;
}

export interface TokenLike {
  mint: string;
  symbol: string;
  name: string;
  verified: boolean;
  poolCreatedAt: string | null;
  liquidityUsd: number | null;
  priceChangePct: Record<MarketTimeframeKey, number | null>;
  volumeUsd: Record<MarketTimeframeKey, number | null>;
}

export function filterAndSortTokens<T extends TokenLike>(
  items: T[],
  timeframe: MarketTimeframeKey,
  filters: TokenFilterOptions,
  sortKey: TokenSortKey
): T[] {
  const q = filters.query.trim().toLowerCase();
  const nowMs = filters.nowMs ?? Date.now();
  const maxAgeMs =
    filters.maxAgeHours !== null && filters.maxAgeHours > 0
      ? filters.maxAgeHours * 60 * 60 * 1000
      : null;

  const filtered = items.filter((t) => {
    if (filters.verifiedOnly && !t.verified) return false;
    if (
      filters.minLiquidityUsd > 0 &&
      (t.liquidityUsd === null || t.liquidityUsd < filters.minLiquidityUsd)
    ) {
      return false;
    }
    if (maxAgeMs !== null) {
      const createdMs = t.poolCreatedAt ? Date.parse(t.poolCreatedAt) : NaN;
      if (!Number.isFinite(createdMs) || nowMs - createdMs > maxAgeMs) {
        return false;
      }
    }
    if (!q) return true;
    return (
      t.symbol.toLowerCase().includes(q) ||
      t.name.toLowerCase().includes(q) ||
      t.mint.toLowerCase().includes(q)
    );
  });

  if (sortKey === "default") return filtered;

  return [...filtered].sort((a, b) => {
    if (sortKey === "change_desc") {
      return compareNullableDesc(a.priceChangePct[timeframe], b.priceChangePct[timeframe]);
    }
    if (sortKey === "change_asc") {
      return compareNullableAsc(a.priceChangePct[timeframe], b.priceChangePct[timeframe]);
    }
    if (sortKey === "volume_desc") {
      return compareNullableDesc(a.volumeUsd[timeframe], b.volumeUsd[timeframe]);
    }
    if (sortKey === "liquidity_desc") {
      return compareNullableDesc(a.liquidityUsd, b.liquidityUsd);
    }
    if (sortKey === "newest") {
      const aTs = a.poolCreatedAt ? Date.parse(a.poolCreatedAt) : NaN;
      const bTs = b.poolCreatedAt ? Date.parse(b.poolCreatedAt) : NaN;
      return compareNullableDesc(
        Number.isFinite(aTs) ? aTs : null,
        Number.isFinite(bTs) ? bTs : null
      );
    }
    return 0;
  });
}

export interface StockLike {
  symbol: string;
  name: string;
  referenceSymbol: string;
  solanaMint: string;
  assetClass: "equity" | "etf";
  spreadPct: number | null;
  priceChange24hPct: number | null;
  priceChangePct: Record<MarketTimeframeKey, number | null>;
  marketCapUsd: number | null;
  solanaLiquidityUsd: number | null;
}

export function filterAndSortStocks<T extends StockLike>(
  items: T[],
  timeframe: MarketTimeframeKey,
  opts: { query: string; assetClass: "all" | "equity" | "etf" },
  sortKey: StockSortKey
): T[] {
  const q = opts.query.trim().toLowerCase();

  const filtered = items.filter((s) => {
    if (opts.assetClass !== "all" && s.assetClass !== opts.assetClass) return false;
    if (!q) return true;
    return (
      s.symbol.toLowerCase().includes(q) ||
      s.name.toLowerCase().includes(q) ||
      s.referenceSymbol.toLowerCase().includes(q) ||
      s.solanaMint.toLowerCase().includes(q)
    );
  });

  if (sortKey === "default") return filtered;

  const pctFor = (s: T) =>
    s.priceChangePct?.[timeframe] ?? (timeframe === "h24" ? s.priceChange24hPct : null);

  return [...filtered].sort((a, b) => {
    if (sortKey === "change_desc") return compareNullableDesc(pctFor(a), pctFor(b));
    if (sortKey === "change_asc") return compareNullableAsc(pctFor(a), pctFor(b));
    if (sortKey === "mcap_desc") return compareNullableDesc(a.marketCapUsd, b.marketCapUsd);
    if (sortKey === "liquidity_desc") {
      return compareNullableDesc(a.solanaLiquidityUsd, b.solanaLiquidityUsd);
    }
    if (sortKey === "spread_asc") {
      const aSpread =
        a.spreadPct !== null && Number.isFinite(a.spreadPct) ? Math.abs(a.spreadPct) : null;
      const bSpread =
        b.spreadPct !== null && Number.isFinite(b.spreadPct) ? Math.abs(b.spreadPct) : null;
      return compareNullableAsc(aSpread, bSpread);
    }
    return 0;
  });
}

export interface CommodityLike {
  symbol: string;
  name: string;
  issuer: string;
  issuerKey: "ondo" | "xstocks" | "other";
  solanaMint: string;
  liquidityUsd: number | null;
  priceChangePct: Record<MarketTimeframeKey, number | null>;
  volumeUsd: Record<MarketTimeframeKey, number | null>;
}

export function filterAndSortCommodities<T extends CommodityLike>(
  items: T[],
  timeframe: MarketTimeframeKey,
  opts: { query: string; issuerKey: "all" | "ondo" | "xstocks" },
  sortKey: CommoditySortKey
): T[] {
  const q = opts.query.trim().toLowerCase();

  const filtered = items.filter((c) => {
    if (opts.issuerKey !== "all" && c.issuerKey !== opts.issuerKey) return false;
    if (!q) return true;
    return (
      c.symbol.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      c.issuer.toLowerCase().includes(q) ||
      c.solanaMint.toLowerCase().includes(q)
    );
  });

  if (sortKey === "default") return filtered;

  return [...filtered].sort((a, b) => {
    if (sortKey === "change_desc") {
      return compareNullableDesc(a.priceChangePct[timeframe], b.priceChangePct[timeframe]);
    }
    if (sortKey === "change_asc") {
      return compareNullableAsc(a.priceChangePct[timeframe], b.priceChangePct[timeframe]);
    }
    if (sortKey === "volume_desc") {
      return compareNullableDesc(a.volumeUsd[timeframe], b.volumeUsd[timeframe]);
    }
    if (sortKey === "liquidity_desc") {
      return compareNullableDesc(a.liquidityUsd, b.liquidityUsd);
    }
    return 0;
  });
}
