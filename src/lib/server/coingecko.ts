import { SUPPORTED_CURRENCIES, type FiatCurrencyCode } from "@/lib/currencies";
import type {
  MarketCommodityItem,
  MarketTokenItem,
  MultiFiatRates,
  NewsArticle,
  ShieldCheckRow,
  ShieldVerdict,
  TimeframeMetrics,
  TokenizedStockItem,
  TokenShieldReport,
  WalletTradeItem,
} from "@/lib/types";

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const MEMORY_CACHE = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const entry = MEMORY_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    MEMORY_CACHE.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): T {
  MEMORY_CACHE.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

function getBaseUrl(): string {
  return (process.env.COINGECKO_API_BASE_URL || "https://pro-api.coingecko.com/api/v3").replace(
    /\/$/,
    ""
  );
}

function getApiKey(): string {
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (!key) {
    throw new Error("COINGECKO_API_KEY is not configured.");
  }
  return key;
}

async function cgFetch<T>(path: string, ttlMs = 0): Promise<T> {
  const cacheKey = `cg:${path}`;
  if (ttlMs > 0) {
    const hit = getCached<T>(cacheKey);
    if (hit !== null) return hit;
  }

  const url = `${getBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
  const res = await fetch(url, {
    headers: {
      "x-cg-pro-api-key": getApiKey(),
      accept: "application/json",
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`CoinGecko API ${res.status} on ${path}: ${body.slice(0, 200)}`);
  }

  const json = (await res.json()) as T;
  if (ttlMs > 0) {
    setCached(cacheKey, json, ttlMs);
  }
  return json;
}

function toNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Fetch live SOL and USDC multi-fiat FX rates across all supported SAPA currencies.
 */
export async function getMultiFiatRates(): Promise<MultiFiatRates> {
  const vs = SUPPORTED_CURRENCIES.map((c) => c.coingeckoId).join(",");
  interface SimplePriceResp {
    solana?: Record<string, number>;
    "usd-coin"?: Record<string, number>;
  }

  const data = await cgFetch<SimplePriceResp>(
    `/simple/price?ids=solana,usd-coin&vs_currencies=${vs}&include_24hr_change=true`,
    30_000
  );

  const sol = data.solana;
  const usdc = data["usd-coin"];
  if (!sol || !usdc || !sol.usd || !usdc.usd) {
    throw new Error("CoinGecko /simple/price missing required solana or usd-coin rates.");
  }

  const usdToFiat = {} as Record<FiatCurrencyCode, number>;
  const solFiat = {} as Record<FiatCurrencyCode, number>;
  const usdcFiat = {} as Record<FiatCurrencyCode, number>;

  for (const item of SUPPORTED_CURRENCIES) {
    const key = item.coingeckoId;
    const sVal = sol[key];
    const uVal = usdc[key];
    if (typeof sVal !== "number" || typeof uVal !== "number") {
      throw new Error(`CoinGecko missing ${item.code} rate.`);
    }
    solFiat[item.code] = sVal;
    usdcFiat[item.code] = uVal;
    usdToFiat[item.code] = uVal / usdc.usd;
  }

  return {
    updatedAt: new Date().toISOString(),
    solUsd: sol.usd,
    usdcUsd: usdc.usd,
    usdToFiat,
    solFiat,
    usdcFiat,
    sol24hChangePct: typeof sol.usd_24h_change === "number" ? sol.usd_24h_change : null,
  };
}

export interface OnchainTokenPrice {
  priceUsd: number | null;
  change24hPct: number | null;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
}

/**
 * Batch-fetch live Solana onchain token prices from CoinGecko (30 mints per batch).
 */
export async function getOnchainTokenPrices(
  mints: string[]
): Promise<Record<string, OnchainTokenPrice>> {
  const unique = Array.from(new Set(mints.filter(Boolean)));
  const out: Record<string, OnchainTokenPrice> = {};
  if (unique.length === 0) return out;

  interface TokenPriceResp {
    data?: {
      attributes?: {
        token_prices?: Record<string, string>;
        market_cap_usd?: Record<string, string | null>;
        h24_volume_usd?: Record<string, string | null>;
        h24_price_change_percentage?: Record<string, string | null>;
      };
    };
  }

  for (let i = 0; i < unique.length; i += 30) {
    const chunk = unique.slice(i, i + 30);
    const joined = chunk.join(",");
    const resp = await cgFetch<TokenPriceResp>(
      `/onchain/simple/networks/solana/token_price/${encodeURIComponent(
        joined
      )}?include_24hr_vol=true&include_24hr_price_change=true&include_market_cap=true`,
      20_000
    );

    const attr = resp.data?.attributes;
    if (!attr) continue;
    for (const mint of chunk) {
      out[mint] = {
        priceUsd: toNum(attr.token_prices?.[mint]),
        change24hPct: toNum(attr.h24_price_change_percentage?.[mint]),
        volume24hUsd: toNum(attr.h24_volume_usd?.[mint]),
        marketCapUsd: toNum(attr.market_cap_usd?.[mint]),
      };
    }
  }

  return out;
}

export interface TokenMultiMeta {
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  priceUsd: number | null;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
  totalReserveUsd: number | null;
  topPoolAddress: string | null;
  topPoolReserveUsd: number | null;
  poolCreatedAt: string | null;
  priceChangePct: TimeframeMetrics;
  volumeUsd: TimeframeMetrics;
}

/**
 * Batch-fetch Solana token metadata and top DEX pool liquidity via /tokens/multi.
 */
export async function getTokensMultiMetadata(
  mints: string[]
): Promise<Record<string, TokenMultiMeta>> {
  const unique = Array.from(new Set(mints.filter(Boolean)));
  const out: Record<string, TokenMultiMeta> = {};
  if (unique.length === 0) return out;

  interface MultiResp {
    data?: Array<{
      attributes?: {
        address?: string;
        name?: string;
        symbol?: string;
        decimals?: number;
        image_url?: string | null;
        coingecko_coin_id?: string | null;
        price_usd?: string | null;
        volume_usd?: { h24?: string | null };
        market_cap_usd?: string | null;
        total_reserve_in_usd?: string | null;
      };
      relationships?: {
        top_pools?: { data?: Array<{ id?: string }> };
      };
    }>;
    included?: Array<{
      id?: string;
      type?: string;
      attributes?: {
        address?: string;
        reserve_in_usd?: string | null;
        pool_created_at?: string | null;
        price_change_percentage?: {
          m5?: string | null;
          h1?: string | null;
          h6?: string | null;
          h24?: string | null;
        };
        volume_usd?: {
          m5?: string | null;
          h1?: string | null;
          h6?: string | null;
          h24?: string | null;
        };
      };
    }>;
  }

  for (let i = 0; i < unique.length; i += 30) {
    const chunk = unique.slice(i, i + 30);
    const resp = await cgFetch<MultiResp>(
      `/onchain/networks/solana/tokens/multi/${encodeURIComponent(
        chunk.join(",")
      )}?include=top_pools`,
      30_000
    );

    const poolMap = new Map<
      string,
      {
        address: string | null;
        reserveUsd: number | null;
        poolCreatedAt: string | null;
        priceChangePct: TimeframeMetrics;
        volumeUsd: TimeframeMetrics;
      }
    >();
    for (const inc of resp.included || []) {
      if (inc.id && inc.type === "pool") {
        const pa = inc.attributes;
        poolMap.set(inc.id, {
          address: pa?.address || null,
          reserveUsd: toNum(pa?.reserve_in_usd),
          poolCreatedAt: pa?.pool_created_at || null,
          priceChangePct: {
            m5: toNum(pa?.price_change_percentage?.m5),
            h1: toNum(pa?.price_change_percentage?.h1),
            h6: toNum(pa?.price_change_percentage?.h6),
            h24: toNum(pa?.price_change_percentage?.h24),
          },
          volumeUsd: {
            m5: toNum(pa?.volume_usd?.m5),
            h1: toNum(pa?.volume_usd?.h1),
            h6: toNum(pa?.volume_usd?.h6),
            h24: toNum(pa?.volume_usd?.h24),
          },
        });
      }
    }

    for (const item of resp.data || []) {
      const a = item.attributes;
      if (!a?.address) continue;
      const topPoolId = item.relationships?.top_pools?.data?.[0]?.id;
      const topPool = topPoolId ? poolMap.get(topPoolId) : undefined;
      const h24Vol = toNum(a.volume_usd?.h24) ?? topPool?.volumeUsd.h24 ?? null;
      out[a.address] = {
        address: a.address,
        name: a.name || a.symbol || a.address.slice(0, 6),
        symbol: a.symbol || a.address.slice(0, 4).toUpperCase(),
        decimals: typeof a.decimals === "number" ? a.decimals : 6,
        imageUrl: a.image_url || null,
        coingeckoCoinId: a.coingecko_coin_id || null,
        priceUsd: toNum(a.price_usd),
        volume24hUsd: h24Vol,
        marketCapUsd: toNum(a.market_cap_usd),
        totalReserveUsd: toNum(a.total_reserve_in_usd),
        topPoolAddress: topPool?.address || null,
        topPoolReserveUsd: topPool?.reserveUsd ?? null,
        poolCreatedAt: topPool?.poolCreatedAt ?? null,
        priceChangePct: topPool?.priceChangePct ?? {
          m5: null,
          h1: null,
          h6: null,
          h24: null,
        },
        volumeUsd: {
          m5: topPool?.volumeUsd.m5 ?? null,
          h1: topPool?.volumeUsd.h1 ?? null,
          h6: topPool?.volumeUsd.h6 ?? null,
          h24: h24Vol,
        },
      };
    }
  }

  return out;
}

/**
 * Full live SAPA Shield pre-swap safety audit using Token Info, Top Holders, Pools, and Recent Trades.
 */
export async function getTokenSafetyAudit(mint: string): Promise<TokenShieldReport> {
  interface TokenInfoResp {
    data?: {
      attributes?: {
        address?: string;
        name?: string;
        symbol?: string;
        decimals?: number;
        image_url?: string | null;
        coingecko_coin_id?: string | null;
        gt_score?: number | null;
        gt_verified?: boolean;
        holders?: {
          count?: number | null;
          distribution_percentage?: {
            top_10?: string | number | null;
          };
        };
        mint_authority?: string | null;
        freeze_authority?: string | null;
        is_honeypot?: string | null;
      };
    };
  }

  interface TopHoldersResp {
    data?: {
      attributes?: {
        holders?: Array<{
          rank?: number;
          address?: string;
          label?: string | null;
          percentage?: string | number;
          value?: string | number | null;
        }>;
      };
    };
  }

  interface TokenPoolsResp {
    data?: Array<{
      attributes?: {
        address?: string;
        name?: string;
        pool_created_at?: string | null;
        base_token_price_usd?: string | null;
        quote_token_price_usd?: string | null;
        token_price_usd?: string | null;
        fdv_usd?: string | null;
        market_cap_usd?: string | null;
        reserve_in_usd?: string | null;
        volume_usd?: { h24?: string | null };
        price_change_percentage?: { h24?: string | null };
      };
      relationships?: {
        base_token?: { data?: { id?: string } };
      };
    }>;
  }

  interface PoolTradesResp {
    data?: Array<{
      attributes?: {
        kind?: string;
        volume_in_usd?: string | null;
      };
    }>;
  }

  const [infoRes, holdersRes, poolsRes, multiMeta] = await Promise.allSettled([
    cgFetch<TokenInfoResp>(`/onchain/networks/solana/tokens/${mint}/info`, 20_000),
    cgFetch<TopHoldersResp>(`/onchain/networks/solana/tokens/${mint}/top_holders`, 20_000),
    cgFetch<TokenPoolsResp>(`/onchain/networks/solana/tokens/${mint}/pools?page=1`, 20_000),
    getTokensMultiMetadata([mint]),
  ]);

  const infoAttr = infoRes.status === "fulfilled" ? infoRes.value.data?.attributes : undefined;
  const metaFallback = multiMeta.status === "fulfilled" ? multiMeta.value[mint] : undefined;

  if (!infoAttr && !metaFallback) {
    throw new Error("Token not found on Solana via CoinGecko.");
  }

  const topPool =
    poolsRes.status === "fulfilled" ? poolsRes.value.data?.[0]?.attributes : undefined;
  const topPoolBaseId =
    poolsRes.status === "fulfilled"
      ? poolsRes.value.data?.[0]?.relationships?.base_token?.data?.id
      : undefined;

  const poolAddress = topPool?.address || metaFallback?.topPoolAddress || null;
  let recentBuysCount = 0;
  let recentSellsCount = 0;
  let recentSellVolumeSharePct: number | null = null;

  if (poolAddress) {
    try {
      const tradesResp = await cgFetch<PoolTradesResp>(
        `/onchain/networks/solana/pools/${poolAddress}/trades`,
        15_000
      );
      let buyVol = 0;
      let sellVol = 0;
      for (const t of tradesResp.data || []) {
        const kind = t.attributes?.kind;
        const vol = toNum(t.attributes?.volume_in_usd) ?? 0;
        if (kind === "buy") {
          recentBuysCount += 1;
          buyVol += vol;
        } else if (kind === "sell") {
          recentSellsCount += 1;
          sellVol += vol;
        }
      }
      if (buyVol + sellVol > 0) {
        recentSellVolumeSharePct = (sellVol / (buyVol + sellVol)) * 100;
      }
    } catch {
      // Optional pool trades failure does not break core audit
    }
  }

  const priceUsd =
    metaFallback?.priceUsd ??
    (topPoolBaseId === `solana_${mint}`
      ? toNum(topPool?.base_token_price_usd)
      : toNum(topPool?.token_price_usd)) ??
    null;

  const liquidityUsd = toNum(topPool?.reserve_in_usd) ?? metaFallback?.totalReserveUsd ?? null;
  const volume24hUsd = toNum(topPool?.volume_usd?.h24) ?? metaFallback?.volume24hUsd ?? null;
  const top10HolderPct = toNum(infoAttr?.holders?.distribution_percentage?.top_10);
  const mintAuth = (infoAttr?.mint_authority || "unknown").toLowerCase();
  const freezeAuth = (infoAttr?.freeze_authority || "unknown").toLowerCase();
  const isHoneypot = (infoAttr?.is_honeypot || "unknown").toLowerCase();
  const poolCreatedAt = topPool?.pool_created_at || null;

  const poolAgeDays = poolCreatedAt
    ? (Date.now() - new Date(poolCreatedAt).getTime()) / (1000 * 60 * 60 * 24)
    : null;

  const checks: ShieldCheckRow[] = [
    {
      key: "mint_authority",
      label: "Can creator print new tokens?",
      status: mintAuth === "no" ? "good" : mintAuth === "yes" ? "bad" : "unknown",
      value: mintAuth === "no" ? "No (Renounced)" : mintAuth === "yes" ? "Yes (Active)" : "Unknown",
      explanation:
        mintAuth === "no"
          ? "Supply is fixed — the creator cannot mint extra tokens out of thin air."
          : mintAuth === "yes"
          ? "Mint authority is still enabled; new supply could be minted at any time."
          : "Mint authority status was not returned for this token.",
    },
    {
      key: "freeze_authority",
      label: "Can creator freeze your wallet?",
      status: freezeAuth === "no" ? "good" : freezeAuth === "yes" ? "bad" : "unknown",
      value: freezeAuth === "no" ? "No (Safe)" : freezeAuth === "yes" ? "Yes (Risk)" : "Unknown",
      explanation:
        freezeAuth === "no"
          ? "Transfers cannot be frozen by the token deployer."
          : freezeAuth === "yes"
          ? "Freeze authority is active — holders could be blocked from transferring or selling."
          : "Freeze authority status was not returned.",
    },
    {
      key: "liquidity",
      label: "Can you actually cash out?",
      status:
        liquidityUsd === null
          ? "unknown"
          : liquidityUsd >= 100_000
          ? "good"
          : liquidityUsd >= 20_000
          ? "warn"
          : "bad",
      value:
        liquidityUsd === null
          ? "No pool found"
          : `$${Math.round(liquidityUsd).toLocaleString("en-US")} pool`,
      explanation:
        liquidityUsd === null
          ? "No active Solana liquidity pool found."
          : liquidityUsd >= 100_000
          ? "Deep Solana DEX liquidity — low slippage for typical consumer swaps."
          : liquidityUsd >= 20_000
          ? "Moderate pool depth — larger swaps may experience noticeable price impact."
          : "Very thin liquidity — exiting even a small position can cause steep slippage.",
    },
    {
      key: "holders",
      label: "Are insiders holding too much?",
      status:
        top10HolderPct === null
          ? "unknown"
          : top10HolderPct <= 45
          ? "good"
          : top10HolderPct <= 70
          ? "warn"
          : "bad",
      value: top10HolderPct === null ? "Unknown" : `Top 10 hold ${top10HolderPct.toFixed(1)}%`,
      explanation:
        top10HolderPct === null
          ? "Holder distribution data unavailable."
          : top10HolderPct <= 45
          ? "Ownership is broadly spread across wallets."
          : top10HolderPct <= 70
          ? "Concentrated top holders (note: check if top wallets are exchanges or treasury locks)."
          : "Heavy concentration — a small group of wallets controls most of the supply.",
    },
    {
      key: "pool_age",
      label: "How established is the main pool?",
      status:
        poolAgeDays === null
          ? "unknown"
          : poolAgeDays >= 30
          ? "good"
          : poolAgeDays >= 3
          ? "warn"
          : "bad",
      value:
        poolAgeDays === null
          ? "Unknown"
          : poolAgeDays >= 1
          ? `${Math.floor(poolAgeDays)} days old`
          : `${Math.max(1, Math.floor(poolAgeDays * 24))} hours old`,
      explanation:
        poolAgeDays === null
          ? "Pool creation timestamp unavailable."
          : poolAgeDays >= 30
          ? "Established trading pool with over a month of live history."
          : "Relatively young pool — newer tokens carry higher volatility and rug risk.",
    },
    {
      key: "sell_pressure",
      label: "Recent DEX buy vs. sell pressure",
      status:
        recentSellVolumeSharePct === null
          ? "unknown"
          : recentSellVolumeSharePct <= 60
          ? "good"
          : recentSellVolumeSharePct <= 80
          ? "warn"
          : "bad",
      value:
        recentSellVolumeSharePct === null
          ? "No recent trades"
          : `${recentBuysCount} buys / ${recentSellsCount} sells (${recentSellVolumeSharePct.toFixed(0)}% sell vol)`,
      explanation:
        recentSellVolumeSharePct === null
          ? "No recent pool trades observed."
          : recentSellVolumeSharePct > 75
          ? "Heavy recent sell-side volume compared to buys."
          : "Balanced two-way trading activity on the top Solana pool.",
    },
  ];

  let verdict: ShieldVerdict = "SAFE";
  let verdictTitle = "Looks healthy to swap";
  let verdictSummary =
    "Mint and freeze authorities are disabled and Solana pool liquidity is solid.";

  if (
    isHoneypot === "yes" ||
    freezeAuth === "yes" ||
    (liquidityUsd !== null && liquidityUsd < 15_000) ||
    liquidityUsd === null
  ) {
    verdict = "AVOID";
    verdictTitle = "High risk — think twice before swapping";
    verdictSummary =
      freezeAuth === "yes"
        ? "Creator still holds freeze authority or pool liquidity is dangerously thin."
        : "Liquidity is too thin or missing on Solana DEXs to exit safely.";
  } else if (
    mintAuth === "yes" ||
    (liquidityUsd !== null && liquidityUsd < 100_000) ||
    (top10HolderPct !== null && top10HolderPct > 65) ||
    (poolAgeDays !== null && poolAgeDays < 7) ||
    (recentSellVolumeSharePct !== null && recentSellVolumeSharePct > 75)
  ) {
    verdict = "CAUTION";
    verdictTitle = "Proceed with caution";
    verdictSummary =
      "No hard block detected, but check holder concentration, mint authority, or pool depth before sizing up.";
  }

  const topHolders =
    holdersRes.status === "fulfilled"
      ? (holdersRes.value.data?.attributes?.holders || []).slice(0, 10).map((h, idx) => ({
          rank: h.rank ?? idx + 1,
          address: h.address || "",
          label: h.label || null,
          percentage: toNum(h.percentage) ?? 0,
          valueUsd: toNum(h.value),
        }))
      : [];

  return {
    mint,
    name: infoAttr?.name || metaFallback?.name || "Unknown Token",
    symbol: infoAttr?.symbol || metaFallback?.symbol || "TOKEN",
    decimals: infoAttr?.decimals ?? metaFallback?.decimals ?? 6,
    imageUrl: infoAttr?.image_url || metaFallback?.imageUrl || null,
    coingeckoCoinId: infoAttr?.coingecko_coin_id || metaFallback?.coingeckoCoinId || null,
    priceUsd,
    fdvUsd: toNum(topPool?.fdv_usd),
    marketCapUsd: toNum(topPool?.market_cap_usd) ?? metaFallback?.marketCapUsd ?? null,
    liquidityUsd,
    volume24hUsd,
    priceChange24hPct: toNum(topPool?.price_change_percentage?.h24),
    poolAddress,
    poolName: topPool?.name || null,
    poolCreatedAt,
    gtScore: infoAttr?.gt_score ?? null,
    gtVerified: Boolean(infoAttr?.gt_verified),
    holdersCount: infoAttr?.holders?.count ?? null,
    top10HolderPct,
    mintAuthority: mintAuth,
    freezeAuthority: freezeAuth,
    isHoneypot,
    recentBuysCount,
    recentSellsCount,
    recentSellVolumeSharePct,
    verdict,
    verdictTitle,
    verdictSummary,
    checks,
    topHolders,
  };
}

function normalizeStockTicker(symbol: string): string {
  const s = symbol.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (s.endsWith("on") && s.length > 3) return s.slice(0, -2);
  if ((s.endsWith("x") || s.endsWith("b")) && s.length > 2) return s.slice(0, -1);
  return s;
}

function detectIssuer(id: string, name: string): { label: string; key: "ondo" | "xstocks" | "other" } {
  const hay = `${id} ${name}`.toLowerCase();
  if (hay.includes("xstock")) return { label: "xStocks", key: "xstocks" };
  if (hay.includes("ondo")) return { label: "Ondo", key: "ondo" };
  if (hay.includes("bstock")) return { label: "bStocks", key: "other" };
  if (hay.includes("prestock")) return { label: "PreStocks", key: "other" };
  return { label: "Solana RWA", key: "other" };
}

async function getSolanaMintByCoinIdMap(): Promise<Map<string, string>> {
  interface CoinListRow {
    id: string;
    platforms?: Record<string, string>;
  }
  const coinsList = await cgFetch<CoinListRow[]>("/coins/list?include_platform=true", 3_600_000);
  const solMintById = new Map<string, string>();
  for (const row of coinsList) {
    const solMint = row.platforms?.solana?.trim();
    if (solMint) {
      solMintById.set(row.id, solMint);
    }
  }
  return solMintById;
}

interface CoinMarketCategoryRow {
  id: string;
  symbol: string;
  name: string;
  image?: string;
  current_price?: number | null;
  market_cap?: number | null;
  price_change_percentage_24h?: number | null;
  total_volume?: number | null;
}

/**
 * Fetch real, live tokenized stocks & ETFs deployed on Solana Mainnet from CoinGecko's
 * tokenized-stock and tokenized-exchange-traded-funds-etfs categories, /coins/list, /rwas/markets, and /tokens/multi.
 */
export async function getLiveSolanaTokenizedStocks(): Promise<TokenizedStockItem[]> {
  const cached = getCached<TokenizedStockItem[]>("sapa:solana-tokenized-stocks-v2");
  if (cached) return cached;

  interface RwaMarketRow {
    id: string;
    symbol: string;
    name: string;
    asset_type: string;
    tokenized_market_data?: {
      current_price?: number | null;
    };
  }

  const [equities, etfs, commodityEtps, solMintById, rwaMarkets] = await Promise.all([
    cgFetch<CoinMarketCategoryRow[]>(
      "/coins/markets?vs_currency=usd&category=tokenized-stock&order=market_cap_desc&per_page=100&page=1",
      60_000
    ),
    cgFetch<CoinMarketCategoryRow[]>(
      "/coins/markets?vs_currency=usd&category=tokenized-exchange-traded-funds-etfs&order=market_cap_desc&per_page=100&page=1",
      60_000
    ),
    cgFetch<CoinMarketCategoryRow[]>(
      "/coins/markets?vs_currency=usd&category=tokenized-commodity-exchange-traded-products-etps&order=market_cap_desc&per_page=50&page=1",
      60_000
    ).catch(() => [] as CoinMarketCategoryRow[]),
    getSolanaMintByCoinIdMap(),
    cgFetch<RwaMarketRow[]>("/rwas/markets?per_page=100&page=1", 60_000),
  ]);

  const commodityIds = new Set(commodityEtps.map((c) => c.id));

  const rwaRefBySymbol = new Map<string, { priceUsd: number; symbol: string }>();
  for (const rwa of rwaMarkets) {
    const refPrice = rwa.tokenized_market_data?.current_price;
    if (typeof refPrice === "number" && refPrice > 0) {
      rwaRefBySymbol.set(rwa.symbol.toLowerCase(), {
        priceUsd: refPrice,
        symbol: rwa.symbol.toUpperCase(),
      });
    }
  }

  const combinedByMint = new Map<
    string,
    { market: CoinMarketCategoryRow; solanaMint: string; assetClass: "equity" | "etf" }
  >();

  for (const m of equities) {
    const solanaMint = solMintById.get(m.id);
    if (!solanaMint || commodityIds.has(m.id) || combinedByMint.has(solanaMint)) continue;
    combinedByMint.set(solanaMint, { market: m, solanaMint, assetClass: "equity" });
  }

  for (const m of etfs) {
    const solanaMint = solMintById.get(m.id);
    if (!solanaMint || commodityIds.has(m.id)) continue;
    if (!combinedByMint.has(solanaMint)) {
      combinedByMint.set(solanaMint, { market: m, solanaMint, assetClass: "etf" });
    } else {
      // Tag existing entry as ETF if it appears in the ETF category
      const existing = combinedByMint.get(solanaMint)!;
      combinedByMint.set(solanaMint, { ...existing, assetClass: "etf" });
    }
  }

  const solanaStocks = Array.from(combinedByMint.values())
    .sort((a, b) => (b.market.market_cap ?? 0) - (a.market.market_cap ?? 0))
    .slice(0, 40);

  const mints = solanaStocks.map((s) => s.solanaMint);
  const onchainMeta = await getTokensMultiMetadata(mints);

  const items: TokenizedStockItem[] = solanaStocks.map(({ market, solanaMint, assetClass }) => {
    const meta = onchainMeta[solanaMint];
    const baseTicker = normalizeStockTicker(market.symbol);
    const ref = rwaRefBySymbol.get(baseTicker) || rwaRefBySymbol.get(market.symbol.toLowerCase());
    const onchainPriceUsd = meta?.priceUsd ?? market.current_price ?? null;
    const referencePriceUsd = ref?.priceUsd ?? market.current_price ?? null;
    const spreadPct =
      onchainPriceUsd !== null && referencePriceUsd !== null && referencePriceUsd > 0
        ? ((onchainPriceUsd - referencePriceUsd) / referencePriceUsd) * 100
        : null;

    return {
      id: market.id,
      symbol: market.symbol.toUpperCase(),
      name: market.name,
      imageUrl: market.image || meta?.imageUrl || null,
      solanaMint,
      issuer: detectIssuer(market.id, market.name).label,
      assetClass,
      referenceSymbol: ref?.symbol || baseTicker.toUpperCase(),
      referencePriceUsd,
      onchainPriceUsd,
      spreadPct,
      priceChange24hPct:
        market.price_change_percentage_24h ?? meta?.priceChangePct.h24 ?? null,
      marketCapUsd: market.market_cap ?? meta?.marketCapUsd ?? null,
      solanaLiquidityUsd: meta?.totalReserveUsd ?? meta?.topPoolReserveUsd ?? null,
      solanaVolume24hUsd: meta?.volume24hUsd ?? market.total_volume ?? null,
      topPoolAddress: meta?.topPoolAddress ?? null,
      decimals: meta?.decimals ?? 8,
    };
  });

  return setCached("sapa:solana-tokenized-stocks-v2", items, 60_000);
}

/**
 * Fetch live tokenized commodities & commodity ETPs on Solana Mainnet (GLDx, SLVon, PAXG, XAUT0, USOon, etc.).
 */
export async function getLiveSolanaCommodities(): Promise<MarketCommodityItem[]> {
  const cached = getCached<MarketCommodityItem[]>("sapa:solana-commodities-v1");
  if (cached) return cached;

  const [commodityEtps, commodities, solMintById] = await Promise.all([
    cgFetch<CoinMarketCategoryRow[]>(
      "/coins/markets?vs_currency=usd&category=tokenized-commodity-exchange-traded-products-etps&order=market_cap_desc&per_page=100&page=1",
      60_000
    ),
    cgFetch<CoinMarketCategoryRow[]>(
      "/coins/markets?vs_currency=usd&category=tokenized-commodities&order=market_cap_desc&per_page=100&page=1",
      60_000
    ),
    getSolanaMintByCoinIdMap(),
  ]);

  const byMint = new Map<string, { market: CoinMarketCategoryRow; solanaMint: string }>();
  for (const m of [...commodityEtps, ...commodities]) {
    const solanaMint = solMintById.get(m.id);
    if (!solanaMint || byMint.has(solanaMint)) continue;
    byMint.set(solanaMint, { market: m, solanaMint });
  }

  const list = Array.from(byMint.values()).slice(0, 30);
  const metaMap = await getTokensMultiMetadata(list.map((c) => c.solanaMint));

  const items: MarketCommodityItem[] = list.map(({ market, solanaMint }) => {
    const meta = metaMap[solanaMint];
    const issuerInfo = detectIssuer(market.id, market.name);
    const h24Change = meta?.priceChangePct.h24 ?? market.price_change_percentage_24h ?? null;
    const h24Vol = meta?.volumeUsd.h24 ?? market.total_volume ?? null;

    return {
      id: market.id,
      symbol: market.symbol.toUpperCase(),
      name: market.name,
      imageUrl: market.image || meta?.imageUrl || null,
      solanaMint,
      issuer: issuerInfo.label,
      issuerKey: issuerInfo.key,
      priceUsd: meta?.priceUsd ?? market.current_price ?? null,
      marketCapUsd: market.market_cap ?? meta?.marketCapUsd ?? null,
      liquidityUsd: meta?.totalReserveUsd ?? meta?.topPoolReserveUsd ?? null,
      poolCreatedAt: meta?.poolCreatedAt ?? null,
      priceChangePct: {
        m5: meta?.priceChangePct.m5 ?? null,
        h1: meta?.priceChangePct.h1 ?? null,
        h6: meta?.priceChangePct.h6 ?? null,
        h24: h24Change,
      },
      volumeUsd: {
        m5: meta?.volumeUsd.m5 ?? null,
        h1: meta?.volumeUsd.h1 ?? null,
        h6: meta?.volumeUsd.h6 ?? null,
        h24: h24Vol,
      },
      decimals: meta?.decimals ?? 8,
    };
  });

  items.sort((a, b) => (b.volumeUsd.h24 ?? 0) - (a.volumeUsd.h24 ?? 0));
  return setCached("sapa:solana-commodities-v1", items, 60_000);
}

/**
 * Fetch live crypto and market news from CoinGecko /news.
 */
export async function getCryptoNews(perPage = 8): Promise<NewsArticle[]> {
  interface RawNewsRow {
    title?: string;
    url?: string;
    image?: string | null;
    author?: string | null;
    posted_at?: string;
    source_name?: string;
    related_coin_ids?: string[];
  }

  const raw = await cgFetch<RawNewsRow[] | { data?: RawNewsRow[] }>(
    `/news?per_page=${Math.min(20, Math.max(1, perPage))}`,
    120_000
  );
  const rows = Array.isArray(raw) ? raw : raw.data || [];

  return rows
    .filter((r) => r.title && r.url)
    .map((r, idx) => ({
      id: `${r.posted_at || idx}-${r.title!.slice(0, 24)}`,
      title: r.title!,
      url: r.url!,
      imageUrl: r.image || null,
      author: r.author || null,
      sourceName: r.source_name || "CoinGecko News",
      postedAt: r.posted_at || new Date().toISOString(),
      relatedCoinIds: Array.isArray(r.related_coin_ids) ? r.related_coin_ids : [],
    }));
}

/**
 * Fetch live trending or top-traded Solana DEX pools with multi-timeframe price changes and volumes.
 */
export async function getSolanaMarketTokens(
  mode: "trending" | "top_traded"
): Promise<MarketTokenItem[]> {
  interface PoolsResp {
    data?: Array<{
      attributes?: {
        address?: string;
        name?: string;
        pool_created_at?: string | null;
        base_token_price_usd?: string | null;
        market_cap_usd?: string | null;
        fdv_usd?: string | null;
        reserve_in_usd?: string | null;
        price_change_percentage?: {
          m5?: string | null;
          h1?: string | null;
          h6?: string | null;
          h24?: string | null;
        };
        volume_usd?: {
          m5?: string | null;
          h1?: string | null;
          h6?: string | null;
          h24?: string | null;
        };
      };
      relationships?: {
        base_token?: { data?: { id?: string } };
        dex?: { data?: { id?: string } };
      };
    }>;
    included?: Array<{
      id?: string;
      type?: string;
      attributes?: {
        address?: string;
        name?: string;
        symbol?: string;
        decimals?: number;
        image_url?: string | null;
        coingecko_coin_id?: string | null;
      };
    }>;
  }

  const endpoint =
    mode === "top_traded"
      ? "/onchain/networks/solana/pools?include=base_token&sort=h24_volume_usd_desc&page=1"
      : "/onchain/networks/solana/trending_pools?include=base_token&page=1";

  const resp = await cgFetch<PoolsResp>(endpoint, 30_000);

  const tokenById = new Map<
    string,
    {
      address: string;
      name: string;
      symbol: string;
      decimals: number;
      imageUrl: string | null;
      verified: boolean;
    }
  >();

  for (const inc of resp.included || []) {
    if (inc.id && inc.type === "token" && inc.attributes?.address) {
      tokenById.set(inc.id, {
        address: inc.attributes.address,
        name: inc.attributes.name || inc.attributes.symbol || inc.attributes.address.slice(0, 6),
        symbol: inc.attributes.symbol || inc.attributes.address.slice(0, 4).toUpperCase(),
        decimals: typeof inc.attributes.decimals === "number" ? inc.attributes.decimals : 6,
        imageUrl: inc.attributes.image_url || null,
        verified: Boolean(inc.attributes.coingecko_coin_id),
      });
    }
  }

  const seenMints = new Set<string>();
  const items: MarketTokenItem[] = [];

  for (const pool of resp.data || []) {
    const baseTokenId = pool.relationships?.base_token?.data?.id;
    const token = baseTokenId ? tokenById.get(baseTokenId) : undefined;
    const mint =
      token?.address ||
      (baseTokenId?.startsWith("solana_") ? baseTokenId.slice(7) : "");
    if (!mint || seenMints.has(mint)) continue;
    seenMints.add(mint);

    const a = pool.attributes;
    items.push({
      mint,
      symbol: token?.symbol || a?.name?.split("/")[0]?.trim() || mint.slice(0, 4).toUpperCase(),
      name: token?.name || a?.name || mint,
      imageUrl: token?.imageUrl || null,
      decimals: token?.decimals ?? 6,
      verified: token?.verified ?? false,
      poolAddress: a?.address || "",
      poolName: a?.name || "",
      poolCreatedAt: a?.pool_created_at || null,
      dexId: pool.relationships?.dex?.data?.id || null,
      priceUsd: toNum(a?.base_token_price_usd),
      marketCapUsd: toNum(a?.market_cap_usd) ?? toNum(a?.fdv_usd),
      liquidityUsd: toNum(a?.reserve_in_usd),
      priceChangePct: {
        m5: toNum(a?.price_change_percentage?.m5),
        h1: toNum(a?.price_change_percentage?.h1),
        h6: toNum(a?.price_change_percentage?.h6),
        h24: toNum(a?.price_change_percentage?.h24),
      },
      volumeUsd: {
        m5: toNum(a?.volume_usd?.m5),
        h1: toNum(a?.volume_usd?.h1),
        h6: toNum(a?.volume_usd?.h6),
        h24: toNum(a?.volume_usd?.h24),
      },
    });
  }

  return items;
}

/**
 * Fetch live CoinGecko Wallet PnL and Solana DEX trades for a given wallet.
 */
export async function getWalletPnlAndTrades(wallet: string): Promise<{
  realizedUsd: number;
  unrealizedUsd: number;
  totalTokensTracked: number;
  trades: WalletTradeItem[];
}> {
  interface PnlResp {
    data?: {
      attributes?: {
        total_realized_pnl_usd?: number | null;
        total_unrealized_pnl_usd?: number | null;
        total_tokens?: number | null;
      };
    };
  }

  interface WalletTradesResp {
    data?: Array<{
      id?: string;
      attributes?: {
        block_timestamp?: string;
        tx_hash?: string;
        kind?: string;
        from_token_address?: string;
        to_token_address?: string;
        from_token_amount?: string;
        to_token_amount?: string;
        volume_in_usd?: string;
      };
    }>;
  }

  const [pnlRes, tradesRes] = await Promise.allSettled([
    cgFetch<PnlResp>(`/onchain/wallets/${wallet}/pnl?networks=solana`, 20_000),
    cgFetch<WalletTradesResp>(`/onchain/networks/solana/wallets/${wallet}/trades`, 20_000),
  ]);

  const pnlAttr = pnlRes.status === "fulfilled" ? pnlRes.value.data?.attributes : undefined;
  const rawTrades = tradesRes.status === "fulfilled" ? tradesRes.value.data || [] : [];

  const mintSet = new Set<string>();
  for (const t of rawTrades) {
    if (t.attributes?.from_token_address) mintSet.add(t.attributes.from_token_address);
    if (t.attributes?.to_token_address) mintSet.add(t.attributes.to_token_address);
  }
  const metaMap =
    mintSet.size > 0
      ? await getTokensMultiMetadata(Array.from(mintSet).slice(0, 30)).catch(() => ({}))
      : {};

  const trades: WalletTradeItem[] = rawTrades.map((t, idx) => {
    const a = t.attributes || {};
    const fromAddr = a.from_token_address || "";
    const toAddr = a.to_token_address || "";
    const metaTyped = metaMap as Record<string, TokenMultiMeta>;
    return {
      id: t.id || `${a.tx_hash || "tx"}-${idx}`,
      txHash: a.tx_hash || "",
      timestamp: a.block_timestamp || new Date().toISOString(),
      kind: a.kind === "buy" || a.kind === "sell" ? a.kind : "swap",
      fromTokenAddress: fromAddr,
      fromTokenSymbol: metaTyped[fromAddr]?.symbol || null,
      fromAmount: toNum(a.from_token_amount) ?? 0,
      toTokenAddress: toAddr,
      toTokenSymbol: metaTyped[toAddr]?.symbol || null,
      toAmount: toNum(a.to_token_amount) ?? 0,
      volumeUsd: toNum(a.volume_in_usd) ?? 0,
    };
  });

  return {
    realizedUsd: pnlAttr?.total_realized_pnl_usd ?? 0,
    unrealizedUsd: pnlAttr?.total_unrealized_pnl_usd ?? 0,
    totalTokensTracked: pnlAttr?.total_tokens ?? 0,
    trades,
  };
}

export interface SearchPoolResult {
  mint: string;
  symbol: string;
  name: string;
  poolName: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
}

/**
 * Search Solana pools/tokens via CoinGecko /onchain/search/pools.
 */
export async function searchSolanaTokens(query: string): Promise<SearchPoolResult[]> {
  interface SearchResp {
    data?: Array<{
      attributes?: {
        name?: string;
        base_token_price_usd?: string | null;
        reserve_in_usd?: string | null;
        volume_usd?: { h24?: string | null };
      };
      relationships?: {
        base_token?: { data?: { id?: string } };
      };
    }>;
  }

  const resp = await cgFetch<SearchResp>(
    `/onchain/search/pools?query=${encodeURIComponent(query)}&network=solana`,
    15_000
  );

  const seenMints = new Set<string>();
  const prelim: Array<{
    mint: string;
    poolName: string;
    priceUsd: number | null;
    liquidityUsd: number | null;
    volume24hUsd: number | null;
  }> = [];

  for (const row of resp.data || []) {
    const rawId = row.relationships?.base_token?.data?.id || "";
    const mint = rawId.startsWith("solana_") ? rawId.slice(7) : rawId;
    if (!mint || seenMints.has(mint)) continue;
    seenMints.add(mint);
    prelim.push({
      mint,
      poolName: row.attributes?.name || mint,
      priceUsd: toNum(row.attributes?.base_token_price_usd),
      liquidityUsd: toNum(row.attributes?.reserve_in_usd),
      volume24hUsd: toNum(row.attributes?.volume_usd?.h24),
    });
    if (prelim.length >= 10) break;
  }

  const meta = await getTokensMultiMetadata(prelim.map((p) => p.mint)).catch(
    () => ({} as Record<string, TokenMultiMeta>)
  );

  return prelim.map((p) => ({
    mint: p.mint,
    symbol: meta[p.mint]?.symbol || p.poolName.split("/")[0]?.trim() || "TOKEN",
    name: meta[p.mint]?.name || p.poolName,
    poolName: p.poolName,
    priceUsd: meta[p.mint]?.priceUsd ?? p.priceUsd,
    liquidityUsd: p.liquidityUsd ?? meta[p.mint]?.totalReserveUsd ?? null,
    volume24hUsd: p.volume24hUsd ?? meta[p.mint]?.volume24hUsd ?? null,
  }));
}
