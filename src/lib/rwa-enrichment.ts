export interface RwaProfile {
  rwaId: string;
  symbol: string;
  name: string;
  assetType: "stock" | "etf" | "commodity";
  coingeckoRwaUrl: string;
  tokenizedPriceUsd: number | null;
  globalTokenizedMarketCapUsd: number | null;
  globalTokenizedVolume24hUsd: number | null;
  marketCapChange24hUsd: number | null;
  marketCapChange24hPct: number | null;
  high24hUsd: number | null;
  low24hUsd: number | null;
  performance: {
    h1: number | null;
    h24: number | null;
    d7: number | null;
    d14: number | null;
    d30: number | null;
    d200: number | null;
    y1: number | null;
  };
  lastUpdated: string | null;
}

export interface RawRwaListItem {
  id?: string;
  symbol?: string;
  name?: string;
  asset_type?: string;
}

const COMMODITY_SYMBOL_ALIASES: Record<string, string> = {
  xaut: "xau",
  paxg: "xau",
  gold: "xau",
  xagx: "xag",
  kag: "xag",
  silver: "xag",
  copper: "hg",
  cperx: "cper",
  uso: "uso",
  oil: "uso",
};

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

/**
 * Matches a Solana stock/commodity asset against CoinGecko `/rwas/list` entries
 * to find its canonical RWA id (e.g. `NVDAx` -> `nvidia`, `GOLD`/`XAUT` -> `gold`).
 */
export function resolveRwaIdFromList(
  list: RawRwaListItem[],
  params: {
    referenceSymbol?: string | null;
    symbol?: string | null;
    name?: string | null;
    kind: "stock" | "commodity";
  }
): string | null {
  if (!Array.isArray(list) || list.length === 0) return null;

  const candidates: string[] = [];
  const pushCandidate = (val?: string | null) => {
    const cleaned = val?.trim().toLowerCase();
    if (cleaned && !candidates.includes(cleaned)) {
      candidates.push(cleaned);
    }
  };

  pushCandidate(params.referenceSymbol);

  const symLower = params.symbol?.trim().toLowerCase();
  if (symLower) {
    pushCandidate(symLower);
    if (symLower.length >= 3 && symLower.endsWith("x")) {
      pushCandidate(symLower.slice(0, -1));
    }
    if (symLower.length >= 4 && symLower.endsWith("on")) {
      pushCandidate(symLower.slice(0, -2));
    }
    if (COMMODITY_SYMBOL_ALIASES[symLower]) {
      pushCandidate(COMMODITY_SYMBOL_ALIASES[symLower]);
    }
  }

  const refLower = params.referenceSymbol?.trim().toLowerCase();
  if (refLower && COMMODITY_SYMBOL_ALIASES[refLower]) {
    pushCandidate(COMMODITY_SYMBOL_ALIASES[refLower]);
  }

  if (params.kind === "commodity" && params.name) {
    const nameLower = params.name.toLowerCase();
    if (nameLower.includes("gold")) pushCandidate("xau");
    else if (nameLower.includes("silver")) pushCandidate("xag");
  }

  const isPreferredType = (assetType?: string) => {
    const t = assetType?.toLowerCase();
    if (params.kind === "commodity") return t === "commodity" || t === "etf";
    return t === "stock" || t === "etf";
  };

  for (const ticker of candidates) {
    const preferred = list.find(
      (item) =>
        typeof item.id === "string" &&
        item.symbol?.trim().toLowerCase() === ticker &&
        isPreferredType(item.asset_type)
    );
    if (preferred?.id) return preferred.id;
  }

  for (const ticker of candidates) {
    const fallback = list.find(
      (item) => typeof item.id === "string" && item.symbol?.trim().toLowerCase() === ticker
    );
    if (fallback?.id) return fallback.id;
  }

  return null;
}

/**
 * Parses CoinGecko `GET /rwas/{id}?tokenized_market_data=true` response payload.
 */
export function parseRwaDetailPayload(raw: unknown): RwaProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const rwaId = typeof rec.id === "string" ? rec.id.trim() : "";
  if (!rwaId) return null;

  const tmd = rec.tokenized_market_data;
  if (!tmd || typeof tmd !== "object") return null;
  const md = tmd as Record<string, unknown>;

  const rawType = typeof rec.asset_type === "string" ? rec.asset_type.toLowerCase() : "";
  const assetType: RwaProfile["assetType"] =
    rawType === "commodity" ? "commodity" : rawType === "etf" ? "etf" : "stock";

  const symbol =
    typeof rec.symbol === "string" && rec.symbol.trim()
      ? rec.symbol.trim().toUpperCase()
      : rwaId.toUpperCase();
  const name =
    typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : symbol;
  const webSlug =
    typeof rec.web_slug === "string" && rec.web_slug.trim() ? rec.web_slug.trim() : rwaId;

  const h24 =
    toFiniteNum(md.price_change_percentage_24h_in_currency) ??
    toFiniteNum(md.price_change_percentage_24h);

  return {
    rwaId,
    symbol,
    name,
    assetType,
    coingeckoRwaUrl: `https://www.coingecko.com/en/rwas/${encodeURIComponent(webSlug)}`,
    tokenizedPriceUsd: toFiniteNum(md.current_price),
    globalTokenizedMarketCapUsd: toFiniteNum(md.market_cap),
    globalTokenizedVolume24hUsd: toFiniteNum(md.total_volume),
    marketCapChange24hUsd: toFiniteNum(md.market_cap_change_24h),
    marketCapChange24hPct: toFiniteNum(md.market_cap_change_percentage_24h),
    high24hUsd: toFiniteNum(md.high_24h),
    low24hUsd: toFiniteNum(md.low_24h),
    performance: {
      h1: toFiniteNum(md.price_change_percentage_1h_in_currency),
      h24,
      d7: toFiniteNum(md.price_change_percentage_7d_in_currency),
      d14: toFiniteNum(md.price_change_percentage_14d_in_currency),
      d30: toFiniteNum(md.price_change_percentage_30d_in_currency),
      d200: toFiniteNum(md.price_change_percentage_200d_in_currency),
      y1: toFiniteNum(md.price_change_percentage_1y_in_currency),
    },
    lastUpdated:
      typeof md.last_updated === "string" && md.last_updated.trim()
        ? md.last_updated.trim()
        : typeof rec.last_updated === "string" && rec.last_updated.trim()
        ? rec.last_updated.trim()
        : null,
  };
}
