import { buildAssetSocialProfile } from "@/lib/asset-social";
import { SUPPORTED_CURRENCIES, type FiatCurrencyCode } from "@/lib/currencies";
import {
  buildSolanaMoversList,
  type MarketMoversResponse,
  type MoverDuration,
} from "@/lib/market-movers";
import { filterCleanEnglishNews } from "@/lib/news-filter";
import {
  parseHoldersChartPayload,
  parseTokenWhaleTradesPayload,
  parseTopTradersPayload,
  type TokenOnchainIntelResponse,
} from "@/lib/onchain-intel";
import { parseWalletPnlPayload, type HoldingPnl } from "@/lib/portfolio-stats";
import {
  parseRwaDetailPayload,
  resolveRwaIdFromList,
  type RawRwaListItem,
  type RwaProfile,
} from "@/lib/rwa-enrichment";
import { cachedFetch, cachedFetchWithMeta, type CacheStatus } from "@/lib/server/cache";
import { simulateRoundTripSellability } from "@/lib/server/jupiter";
import { attachAndRecordShieldHistory } from "@/lib/server/shield-history";
import { WHY_IT_MATTERS_BY_KEY, computeShieldScore } from "@/lib/shield-scoring";
import type {
  AnalysisSignal,
  AssetChartResponse,
  AssetDetailResponse,
  AssetKind,
  ChartCandlePoint,
  ChartRangeKey,
  MarketCommodityItem,
  MarketTokenItem,
  MultiFiatRates,
  NewsArticle,
  ShieldCheckRow,
  TimeframeMetrics,
  TokenizedStockItem,
  TokenShieldReport,
  WalletTradeItem,
} from "@/lib/types";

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

async function rawCgFetch<T>(path: string): Promise<T> {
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

  return (await res.json()) as T;
}

async function cgFetch<T>(path: string, ttlSeconds = 0): Promise<T> {
  if (ttlSeconds > 0) {
    return cachedFetch<T>(`cg:v1:${path}`, ttlSeconds, () => rawCgFetch<T>(path));
  }
  return rawCgFetch<T>(path);
}

function toNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export async function getMultiFiatRatesCached(): Promise<{
  data: MultiFiatRates;
  cacheStatus: CacheStatus;
}> {
  const { value, cacheStatus } = await cachedFetchWithMeta<MultiFiatRates>(
    "sapa:rates:v1",
    120,
    async () => {
      const vs = SUPPORTED_CURRENCIES.map((c) => c.coingeckoId).join(",");
      interface SimplePriceResp {
        solana?: Record<string, number>;
        "usd-coin"?: Record<string, number>;
      }

      const data = await rawCgFetch<SimplePriceResp>(
        `/simple/price?ids=solana,usd-coin&vs_currencies=${vs}&include_24hr_change=true`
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
  );
  return { data: value, cacheStatus };
}

/**
 * Fetch live SOL and USDC multi-fiat FX rates across all supported SAPA currencies.
 */
export async function getMultiFiatRates(): Promise<MultiFiatRates> {
  const { data } = await getMultiFiatRatesCached();
  return data;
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
      90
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
      90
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
  return cachedFetch<TokenShieldReport>(`sapa:shield:v2:${mint}`, 180, () =>
    computeTokenSafetyAudit(mint)
  );
}

async function computeTokenSafetyAudit(mint: string): Promise<TokenShieldReport> {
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

  const [infoRes, holdersRes, poolsRes, multiMeta, sellSimRes] = await Promise.allSettled([
    cgFetch<TokenInfoResp>(`/onchain/networks/solana/tokens/${mint}/info`, 180),
    cgFetch<TopHoldersResp>(`/onchain/networks/solana/tokens/${mint}/top_holders`, 180),
    cgFetch<TokenPoolsResp>(`/onchain/networks/solana/tokens/${mint}/pools?page=1`, 120),
    getTokensMultiMetadata([mint]),
    simulateRoundTripSellability(mint),
  ]);

  const sellSimulation =
    sellSimRes.status === "fulfilled"
      ? sellSimRes.value
      : {
          tested: false,
          canSell: null,
          roundTripLossPct: null,
          status: "unknown" as const,
          summary: "Reverse sell check unavailable right now.",
        };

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
        90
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

  const rawChecks: ShieldCheckRow[] = [
    {
      key: "sell_simulation",
      label: "Can you sell back to SOL? (Honeypot test)",
      status: sellSimulation.status,
      value:
        sellSimulation.canSell === false
          ? "Blocked (No Sell Route)"
          : sellSimulation.roundTripLossPct !== null
          ? `Sellable (${sellSimulation.roundTripLossPct.toFixed(1)}% round-trip cost)`
          : "Route Unverified",
      explanation: sellSimulation.summary,
    },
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

  const checks: ShieldCheckRow[] = rawChecks.map((row) => ({
    ...row,
    whyItMatters: WHY_IT_MATTERS_BY_KEY[row.key],
  }));

  const { riskScore, verdict, verdictTitle, verdictSummary } = computeShieldScore({
    isHoneypot,
    mintAuthority: mintAuth,
    freezeAuthority: freezeAuth,
    liquidityUsd,
    top10HolderPct,
    poolAgeDays,
    recentSellVolumeSharePct,
    sellSimulation,
  });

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
    riskScore,
    sellSimulation,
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
  const record = await cachedFetch<Record<string, string>>(
    "sapa:sol-mint-map:v1",
    43_200,
    async () => {
      interface CoinListRow {
        id: string;
        platforms?: Record<string, string>;
      }
      const coinsList = await rawCgFetch<CoinListRow[]>("/coins/list?include_platform=true");
      const mapRecord: Record<string, string> = {};
      for (const row of coinsList) {
        const solMint = row.platforms?.solana?.trim();
        if (solMint) {
          mapRecord[row.id] = solMint;
        }
      }
      return mapRecord;
    }
  );
  return new Map<string, string>(Object.entries(record));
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
export async function getLiveSolanaTokenizedStocksCached(): Promise<{
  data: TokenizedStockItem[];
  cacheStatus: CacheStatus;
}> {
  const { value, cacheStatus } = await cachedFetchWithMeta<TokenizedStockItem[]>(
    "sapa:solana-tokenized-stocks:v3",
    300,
    async () => {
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
          300
        ),
        cgFetch<CoinMarketCategoryRow[]>(
          "/coins/markets?vs_currency=usd&category=tokenized-exchange-traded-funds-etfs&order=market_cap_desc&per_page=100&page=1",
          300
        ),
        cgFetch<CoinMarketCategoryRow[]>(
          "/coins/markets?vs_currency=usd&category=tokenized-commodity-exchange-traded-products-etps&order=market_cap_desc&per_page=50&page=1",
          300
        ).catch(() => [] as CoinMarketCategoryRow[]),
        getSolanaMintByCoinIdMap(),
        cgFetch<RwaMarketRow[]>("/rwas/markets?per_page=100&page=1", 300),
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
          const existing = combinedByMint.get(solanaMint)!;
          combinedByMint.set(solanaMint, { ...existing, assetClass: "etf" });
        }
      }

      const solanaStocks = Array.from(combinedByMint.values())
        .sort((a, b) => (b.market.market_cap ?? 0) - (a.market.market_cap ?? 0))
        .slice(0, 40);

      const mints = solanaStocks.map((s) => s.solanaMint);
      const onchainMeta = await getTokensMultiMetadata(mints);

      return solanaStocks.map(({ market, solanaMint, assetClass }) => {
        const meta = onchainMeta[solanaMint];
        const baseTicker = normalizeStockTicker(market.symbol);
        const ref =
          rwaRefBySymbol.get(baseTicker) || rwaRefBySymbol.get(market.symbol.toLowerCase());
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
          priceChangePct: {
            m5: meta?.priceChangePct.m5 ?? null,
            h1: meta?.priceChangePct.h1 ?? null,
            h6: meta?.priceChangePct.h6 ?? null,
            h24: meta?.priceChangePct.h24 ?? market.price_change_percentage_24h ?? null,
          },
          marketCapUsd: market.market_cap ?? meta?.marketCapUsd ?? null,
          solanaLiquidityUsd: meta?.totalReserveUsd ?? meta?.topPoolReserveUsd ?? null,
          solanaVolume24hUsd: meta?.volume24hUsd ?? market.total_volume ?? null,
          topPoolAddress: meta?.topPoolAddress ?? null,
          decimals: meta?.decimals ?? 8,
        };
      });
    }
  );
  return { data: value, cacheStatus };
}

/**
 * Fetch real, live tokenized stocks & ETFs deployed on Solana Mainnet.
 */
export async function getLiveSolanaTokenizedStocks(): Promise<TokenizedStockItem[]> {
  const { data } = await getLiveSolanaTokenizedStocksCached();
  return data;
}

export async function getLiveSolanaCommoditiesCached(): Promise<{
  data: MarketCommodityItem[];
  cacheStatus: CacheStatus;
}> {
  const { value, cacheStatus } = await cachedFetchWithMeta<MarketCommodityItem[]>(
    "sapa:solana-commodities:v1",
    300,
    async () => {
      const [commodityEtps, commodities, solMintById] = await Promise.all([
        cgFetch<CoinMarketCategoryRow[]>(
          "/coins/markets?vs_currency=usd&category=tokenized-commodity-exchange-traded-products-etps&order=market_cap_desc&per_page=100&page=1",
          300
        ),
        cgFetch<CoinMarketCategoryRow[]>(
          "/coins/markets?vs_currency=usd&category=tokenized-commodities&order=market_cap_desc&per_page=100&page=1",
          300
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
      return items;
    }
  );
  return { data: value, cacheStatus };
}

/**
 * Fetch live tokenized commodities & commodity ETPs on Solana Mainnet.
 */
export async function getLiveSolanaCommodities(): Promise<MarketCommodityItem[]> {
  const { data } = await getLiveSolanaCommoditiesCached();
  return data;
}

export async function getCryptoNewsCached(perPage = 8): Promise<{
  data: NewsArticle[];
  cacheStatus: CacheStatus;
}> {
  const limit = Math.min(20, Math.max(1, perPage));
  const { value, cacheStatus } = await cachedFetchWithMeta<NewsArticle[]>(
    `sapa:news:v3:${limit}`,
    600,
    async () => {
      interface RawNewsRow {
        title?: string;
        url?: string;
        image?: string | null;
        author?: string | null;
        posted_at?: string;
        source_name?: string;
        related_coin_ids?: string[];
      }

      const [page1Raw, page2Raw] = await Promise.all([
        rawCgFetch<RawNewsRow[] | { data?: RawNewsRow[] }>("/news?per_page=20&page=1"),
        limit > 6
          ? rawCgFetch<RawNewsRow[] | { data?: RawNewsRow[] }>("/news?per_page=20&page=2").catch(
              () => [] as RawNewsRow[]
            )
          : Promise.resolve([] as RawNewsRow[]),
      ]);
      const rows = [
        ...(Array.isArray(page1Raw) ? page1Raw : page1Raw.data || []),
        ...(Array.isArray(page2Raw) ? page2Raw : page2Raw.data || []),
      ];

      const mapped: NewsArticle[] = rows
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

      let cleaned = filterCleanEnglishNews(mapped, limit);
      if (cleaned.length < limit && limit <= 6) {
        const extraRaw = await rawCgFetch<RawNewsRow[] | { data?: RawNewsRow[] }>(
          "/news?per_page=20&page=2"
        ).catch(() => [] as RawNewsRow[]);
        const extraRows = Array.isArray(extraRaw) ? extraRaw : extraRaw.data || [];
        const extraMapped: NewsArticle[] = extraRows
          .filter((r) => r.title && r.url)
          .map((r, idx) => ({
            id: `${r.posted_at || idx}-p2-${r.title!.slice(0, 24)}`,
            title: r.title!,
            url: r.url!,
            imageUrl: r.image || null,
            author: r.author || null,
            sourceName: r.source_name || "CoinGecko News",
            postedAt: r.posted_at || new Date().toISOString(),
            relatedCoinIds: Array.isArray(r.related_coin_ids) ? r.related_coin_ids : [],
          }));
        cleaned = filterCleanEnglishNews([...mapped, ...extraMapped], limit);
      }

      return cleaned;
    }
  );
  return { data: value, cacheStatus };
}

/**
 * Fetch live crypto and market news from CoinGecko /news.
 */
export async function getCryptoNews(perPage = 8): Promise<NewsArticle[]> {
  const { data } = await getCryptoNewsCached(perPage);
  return data;
}

export async function getSolanaMarketTokensCached(
  mode: "trending" | "top_traded" | "new_pools" | "safe_gems"
): Promise<{
  data: MarketTokenItem[];
  cacheStatus: CacheStatus;
}> {
  const { value, cacheStatus } = await cachedFetchWithMeta<MarketTokenItem[]>(
    `sapa:market-tokens:v1:${mode}`,
    mode === "new_pools" ? 60 : 120,
    async () => {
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
          : mode === "new_pools"
          ? "/onchain/networks/solana/new_pools?include=base_token&page=1"
          : mode === "safe_gems"
          ? "/onchain/pools/megafilter?networks=solana&checks=good_gt_score&reserve_in_usd_min=50000&h24_volume_usd_min=25000&sort=h24_volume_usd_desc&include=base_token&page=1"
          : "/onchain/networks/solana/trending_pools?include=base_token&page=1";

      const resp = await rawCgFetch<PoolsResp>(endpoint);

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
            name:
              inc.attributes.name || inc.attributes.symbol || inc.attributes.address.slice(0, 6),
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
          symbol:
            token?.symbol || a?.name?.split("/")[0]?.trim() || mint.slice(0, 4).toUpperCase(),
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
  );
  return { data: value, cacheStatus };
}

/**
 * Fetch live trending or top-traded Solana DEX pools with multi-timeframe price changes and volumes.
 */
export async function getSolanaMarketTokens(
  mode: "trending" | "top_traded" | "new_pools" | "safe_gems"
): Promise<MarketTokenItem[]> {
  const { data } = await getSolanaMarketTokensCached(mode);
  return data;
}

/**
 * Fetch live CoinGecko Wallet PnL and Solana DEX trades for a given wallet.
 */
export async function getWalletPnlAndTrades(wallet: string): Promise<{
  realizedUsd: number;
  unrealizedUsd: number;
  totalTokensTracked: number;
  tokenPnlByMint: Record<string, HoldingPnl>;
  trades: WalletTradeItem[];
}> {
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
    cgFetch<unknown>(`/onchain/wallets/${wallet}/pnl?networks=solana`, 60),
    cgFetch<WalletTradesResp>(`/onchain/networks/solana/wallets/${wallet}/trades`, 60),
  ]);

  const parsedPnl =
    pnlRes.status === "fulfilled"
      ? parseWalletPnlPayload(pnlRes.value)
      : {
          realizedUsd: 0,
          unrealizedUsd: 0,
          totalTokensTracked: 0,
          tokenPnlByMint: {} as Record<string, HoldingPnl>,
        };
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
    realizedUsd: parsedPnl.realizedUsd,
    unrealizedUsd: parsedPnl.unrealizedUsd,
    totalTokensTracked: parsedPnl.totalTokensTracked,
    tokenPnlByMint: parsedPnl.tokenPnlByMint,
    trades,
  };
}

export interface SearchPoolResult {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  verified: boolean;
  poolName: string;
  poolCreatedAt: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
}

/**
 * Search ALL Solana tokens & DEX pools indexed on CoinGecko (global /search + Solana mint map + /onchain/search/pools).
 */
export async function searchSolanaTokens(query: string): Promise<SearchPoolResult[]> {
  interface PoolSearchResp {
    data?: Array<{
      attributes?: {
        name?: string;
        pool_created_at?: string | null;
        base_token_price_usd?: string | null;
        reserve_in_usd?: string | null;
        volume_usd?: { h24?: string | null };
        price_change_percentage?: { h24?: string | null };
      };
      relationships?: {
        base_token?: { data?: { id?: string } };
      };
    }>;
  }

  interface GlobalSearchResp {
    coins?: Array<{
      id?: string;
      name?: string;
      symbol?: string;
      thumb?: string;
      large?: string;
    }>;
  }

  const [poolRes, globalRes, solMintMap] = await Promise.all([
    cgFetch<PoolSearchResp>(
      `/onchain/search/pools?query=${encodeURIComponent(query)}&network=solana`,
      60
    ).catch(() => ({ data: [] }) as PoolSearchResp),
    cgFetch<GlobalSearchResp>(`/search?query=${encodeURIComponent(query)}`, 120).catch(
      () => ({ coins: [] }) as GlobalSearchResp
    ),
    getSolanaMintByCoinIdMap().catch(() => new Map<string, string>()),
  ]);

  const seenMints = new Set<string>();
  const prelim: Array<{
    mint: string;
    symbolHint: string | null;
    nameHint: string | null;
    imageHint: string | null;
    verifiedHint: boolean;
    poolName: string;
    poolCreatedAt: string | null;
    priceUsd: number | null;
    priceChange24hPct: number | null;
    liquidityUsd: number | null;
    volume24hUsd: number | null;
  }> = [];

  // 1. CoinGecko global coin matches that live on Solana Mainnet
  for (const coin of globalRes.coins || []) {
    if (!coin.id) continue;
    const mint = solMintMap.get(coin.id);
    if (!mint || seenMints.has(mint)) continue;
    seenMints.add(mint);
    prelim.push({
      mint,
      symbolHint: coin.symbol?.toUpperCase() || null,
      nameHint: coin.name || null,
      imageHint: coin.large || coin.thumb || null,
      verifiedHint: true,
      poolName: coin.name || coin.symbol || mint,
      poolCreatedAt: null,
      priceUsd: null,
      priceChange24hPct: null,
      liquidityUsd: null,
      volume24hUsd: null,
    });
    if (prelim.length >= 12) break;
  }

  // 2. Live Solana onchain DEX pools (captures newly launched / long-tail SPL tokens)
  for (const row of poolRes.data || []) {
    if (prelim.length >= 12) break;
    const rawId = row.relationships?.base_token?.data?.id || "";
    const mint = rawId.startsWith("solana_") ? rawId.slice(7) : rawId;
    if (!mint || seenMints.has(mint)) continue;
    seenMints.add(mint);
    prelim.push({
      mint,
      symbolHint: null,
      nameHint: null,
      imageHint: null,
      verifiedHint: false,
      poolName: row.attributes?.name || mint,
      poolCreatedAt: row.attributes?.pool_created_at || null,
      priceUsd: toNum(row.attributes?.base_token_price_usd),
      priceChange24hPct: toNum(row.attributes?.price_change_percentage?.h24),
      liquidityUsd: toNum(row.attributes?.reserve_in_usd),
      volume24hUsd: toNum(row.attributes?.volume_usd?.h24),
    });
  }

  if (prelim.length === 0) return [];

  const meta = await getTokensMultiMetadata(prelim.map((p) => p.mint)).catch(
    () => ({} as Record<string, TokenMultiMeta>)
  );

  return prelim.map((p) => {
    const m = meta[p.mint];
    return {
      mint: p.mint,
      symbol: m?.symbol || p.symbolHint || p.poolName.split("/")[0]?.trim() || "TOKEN",
      name: m?.name || p.nameHint || p.poolName,
      imageUrl: m?.imageUrl || p.imageHint || null,
      verified: Boolean(m?.coingeckoCoinId || p.verifiedHint),
      poolName: p.poolName,
      poolCreatedAt: m?.poolCreatedAt ?? p.poolCreatedAt,
      priceUsd: m?.priceUsd ?? p.priceUsd,
      priceChange24hPct: m?.priceChangePct.h24 ?? p.priceChange24hPct,
      liquidityUsd: p.liquidityUsd ?? m?.totalReserveUsd ?? m?.topPoolReserveUsd ?? null,
      volume24hUsd: m?.volume24hUsd ?? p.volume24hUsd ?? null,
    };
  });
}

function cleanDescriptionText(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

const NEWS_STOP_WORDS = new Set([
  "xstock",
  "xstocks",
  "ondo",
  "tokenized",
  "stock",
  "stocks",
  "share",
  "shares",
  "trust",
  "fund",
  "solana",
  "token",
  "coin",
  "etf",
  "etp",
  "corp",
  "inc",
  "group",
  "holdings",
]);

function buildNewsKeywords(params: {
  symbol: string;
  referenceSymbol: string | null;
  name: string;
  coingeckoCoinId: string | null;
}): string[] {
  const out = new Set<string>();
  const add = (word: string) => {
    const clean = word.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (clean.length >= 3 && !NEWS_STOP_WORDS.has(clean)) {
      out.add(clean);
    }
  };
  add(params.symbol);
  if (params.referenceSymbol) add(params.referenceSymbol);
  if (params.coingeckoCoinId) {
    for (const part of params.coingeckoCoinId.split("-")) add(part);
  }
  for (const word of params.name.split(/\s+/)) {
    add(word);
  }
  return Array.from(out);
}

function matchesAssetNews(
  article: NewsArticle,
  coingeckoCoinId: string | null,
  keywords: string[]
): boolean {
  if (coingeckoCoinId && article.relatedCoinIds.includes(coingeckoCoinId)) {
    return true;
  }
  const titleLower = article.title.toLowerCase();
  return keywords.some((kw) => {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\b${escaped}\\b`, "i").test(titleLower);
  });
}

/**
 * Fetch comprehensive Asset Details (price, stats, RWA/Token analysis, description, links, news, and Shield audit).
 */
export async function getAssetFullDetailCached(
  mint: string,
  hintKind?: AssetKind
): Promise<{ data: AssetDetailResponse; cacheStatus: CacheStatus }> {
  const key = `sapa:asset-detail:v5:${mint}:${hintKind || "auto"}`;
  const { value, cacheStatus } = await cachedFetchWithMeta<AssetDetailResponse>(
    key,
    180,
    async () => {
      interface RawTokenInfoResp {
        data?: {
          attributes?: {
            name?: string;
            symbol?: string;
            decimals?: number;
            image_url?: string | null;
            banner_image_url?: string | null;
            coingecko_coin_id?: string | null;
            description?: string | null;
            websites?: string[];
            twitter_handle?: string | null;
            telegram_handle?: string | null;
            discord_url?: string | null;
            farcaster_url?: string | null;
            zora_url?: string | null;
            categories?: string[];
            gt_score?: number | null;
            gt_score_details?: {
              pool?: number | null;
              transaction?: number | null;
              creation?: number | null;
              info?: number | null;
              holders?: number | null;
            };
            gt_verified?: boolean;
            holders?: {
              count?: number | null;
              distribution_percentage?: { top_10?: string | number | null };
            };
            developer_holding_percentage?: string | number | null;
          };
        };
      }

      interface CoinDetailResp {
        id?: string;
        symbol?: string;
        name?: string;
        categories?: string[];
        description?: { en?: string };
        sentiment_votes_up_percentage?: number | null;
        sentiment_votes_down_percentage?: number | null;
        watchlist_portfolio_users?: number | null;
        links?: {
          homepage?: string[];
          whitepaper?: string | null;
          blockchain_site?: string[];
          official_forum_url?: string[];
          chat_url?: string[];
          announcement_url?: string[];
          twitter_screen_name?: string | null;
          telegram_channel_identifier?: string | null;
          subreddit_url?: string | null;
          repos_url?: {
            github?: string[];
          };
        };
        image?: { large?: string; small?: string };
        market_data?: {
          current_price?: { usd?: number | null };
          market_cap?: { usd?: number | null };
          fully_diluted_valuation?: { usd?: number | null };
          total_volume?: { usd?: number | null };
          high_24h?: { usd?: number | null };
          low_24h?: { usd?: number | null };
          ath?: { usd?: number | null };
          ath_change_percentage?: { usd?: number | null };
          price_change_percentage_24h?: number | null;
          price_change_percentage_7d?: number | null;
          price_change_percentage_30d?: number | null;
          circulating_supply?: number | null;
          total_supply?: number | null;
        };
      }

      const [stocksList, commoditiesList, multiMap, rawInfoRes] = await Promise.all([
        getLiveSolanaTokenizedStocks().catch(() => [] as TokenizedStockItem[]),
        getLiveSolanaCommodities().catch(() => [] as MarketCommodityItem[]),
        getTokensMultiMetadata([mint]).catch(() => ({} as Record<string, TokenMultiMeta>)),
        cgFetch<RawTokenInfoResp>(`/onchain/networks/solana/tokens/${mint}/info`, 180).catch(
          () => null
        ),
      ]);

      const matchedStock = stocksList.find((s) => s.solanaMint === mint) || null;
      const matchedCommodity = commoditiesList.find((c) => c.solanaMint === mint) || null;

      let kind: AssetKind = hintKind || "token";
      if (matchedStock) kind = "stock";
      else if (matchedCommodity) kind = "commodity";

      const meta = multiMap[mint];
      const infoAttr = rawInfoRes?.data?.attributes;

      const shield =
        kind === "token"
          ? await getTokenSafetyAudit(mint).catch(() => null)
          : null;

      const coingeckoCoinId =
        matchedStock?.id ||
        matchedCommodity?.id ||
        infoAttr?.coingecko_coin_id ||
        meta?.coingeckoCoinId ||
        shield?.coingeckoCoinId ||
        null;

      const coinDetail = coingeckoCoinId
        ? await cgFetch<CoinDetailResp>(
            `/coins/${encodeURIComponent(
              coingeckoCoinId
            )}?localization=false&tickers=false&market_data=true&community_data=true&developer_data=false`,
            300
          ).catch(() => null)
        : null;

      const symbol =
        matchedStock?.symbol ||
        matchedCommodity?.symbol ||
        shield?.symbol ||
        infoAttr?.symbol ||
        meta?.symbol ||
        coinDetail?.symbol?.toUpperCase() ||
        mint.slice(0, 4).toUpperCase();

      const name =
        matchedStock?.name ||
        matchedCommodity?.name ||
        coinDetail?.name ||
        shield?.name ||
        infoAttr?.name ||
        meta?.name ||
        symbol;

      const imageUrl =
        matchedStock?.imageUrl ||
        matchedCommodity?.imageUrl ||
        coinDetail?.image?.large ||
        shield?.imageUrl ||
        infoAttr?.image_url ||
        meta?.imageUrl ||
        null;

      const referenceSymbol = matchedStock?.referenceSymbol || null;
      const referencePriceUsd = matchedStock?.referencePriceUsd ?? null;
      const priceUsd =
        matchedStock?.onchainPriceUsd ??
        matchedCommodity?.priceUsd ??
        meta?.priceUsd ??
        shield?.priceUsd ??
        coinDetail?.market_data?.current_price?.usd ??
        null;

      const spreadPct = matchedStock?.spreadPct ?? null;
      const liquidityUsd =
        matchedStock?.solanaLiquidityUsd ??
        matchedCommodity?.liquidityUsd ??
        shield?.liquidityUsd ??
        meta?.totalReserveUsd ??
        meta?.topPoolReserveUsd ??
        null;

      const volume24hUsd =
        matchedStock?.solanaVolume24hUsd ??
        matchedCommodity?.volumeUsd.h24 ??
        shield?.volume24hUsd ??
        meta?.volume24hUsd ??
        coinDetail?.market_data?.total_volume?.usd ??
        null;

      const marketCapUsd =
        matchedStock?.marketCapUsd ??
        matchedCommodity?.marketCapUsd ??
        coinDetail?.market_data?.market_cap?.usd ??
        shield?.marketCapUsd ??
        meta?.marketCapUsd ??
        null;

      const fdvUsd =
        coinDetail?.market_data?.fully_diluted_valuation?.usd ?? shield?.fdvUsd ?? null;

      const h24Change =
        matchedStock?.priceChange24hPct ??
        matchedCommodity?.priceChangePct.h24 ??
        meta?.priceChangePct.h24 ??
        shield?.priceChange24hPct ??
        coinDetail?.market_data?.price_change_percentage_24h ??
        null;

      const d7Change = coinDetail?.market_data?.price_change_percentage_7d ?? null;
      const d30Change = coinDetail?.market_data?.price_change_percentage_30d ?? null;
      const athUsd = coinDetail?.market_data?.ath?.usd ?? null;
      const athChangePct = coinDetail?.market_data?.ath_change_percentage?.usd ?? null;

      const top10HolderPct =
        shield?.top10HolderPct ??
        toNum(infoAttr?.holders?.distribution_percentage?.top_10) ??
        null;

      const gtScore = shield?.gtScore ?? infoAttr?.gt_score ?? null;

      const assetNews: NewsArticle[] = [];
      let marketPulseNews: NewsArticle[] = [];

      if (kind !== "token") {
        interface RawNewsRow {
          title?: string;
          url?: string;
          image?: string | null;
          author?: string | null;
          posted_at?: string;
          source_name?: string;
          related_coin_ids?: string[];
        }
        const normalizeNews = (rows: RawNewsRow[]): NewsArticle[] =>
          filterCleanEnglishNews(
            rows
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
              }))
          );

        const [generalNewsPage1Raw, generalNewsPage2Raw, coinNewsRaw] = await Promise.all([
          cgFetch<RawNewsRow[] | { data?: RawNewsRow[] }>("/news?per_page=20&page=1", 600).catch(
            () => [] as RawNewsRow[]
          ),
          cgFetch<RawNewsRow[] | { data?: RawNewsRow[] }>("/news?per_page=20&page=2", 600).catch(
            () => [] as RawNewsRow[]
          ),
          coingeckoCoinId
            ? cgFetch<RawNewsRow[] | { data?: RawNewsRow[] }>(
                `/news?coin_id=${encodeURIComponent(coingeckoCoinId)}&per_page=20`,
                600
              ).catch(() => [] as RawNewsRow[])
            : Promise.resolve([] as RawNewsRow[]),
        ]);

        const generalNews = normalizeNews([
          ...(Array.isArray(generalNewsPage1Raw)
            ? generalNewsPage1Raw
            : generalNewsPage1Raw.data || []),
          ...(Array.isArray(generalNewsPage2Raw)
            ? generalNewsPage2Raw
            : generalNewsPage2Raw.data || []),
        ]);
        const coinNewsCandidates = normalizeNews(
          Array.isArray(coinNewsRaw) ? coinNewsRaw : coinNewsRaw.data || []
        );

        const keywords = buildNewsKeywords({
          symbol,
          referenceSymbol,
          name,
          coingeckoCoinId,
        });

        const seenNewsUrl = new Set<string>();
        for (const art of [...coinNewsCandidates, ...generalNews]) {
          if (seenNewsUrl.has(art.url)) continue;
          if (matchesAssetNews(art, coingeckoCoinId, keywords)) {
            seenNewsUrl.add(art.url);
            assetNews.push(art);
            if (assetNews.length >= 6) break;
          }
        }

        marketPulseNews = assetNews.length === 0 ? generalNews.slice(0, 4) : [];
      }

      // Plain-English SAPA Analysis Signals (strictly derived from live metrics)
      const analysisSignals: AnalysisSignal[] = [];
      let analysisHeadline = `${symbol} live Solana market snapshot`;

      if (kind === "stock" || kind === "commodity") {
        if (spreadPct !== null && referenceSymbol) {
          const absSpread = Math.abs(spreadPct);
          analysisSignals.push({
            label: `Onchain Peg vs ${referenceSymbol}`,
            status: absSpread <= 1.2 ? "good" : absSpread <= 3 ? "warn" : "bad",
            detail:
              absSpread <= 1.2
                ? `Tight ${spreadPct >= 0 ? "+" : ""}${spreadPct.toFixed(2)}% spread against real-world ${referenceSymbol}.`
                : `Trading at ${spreadPct >= 0 ? "+" : ""}${spreadPct.toFixed(2)}% spread vs reference ${referenceSymbol}; consider limit sizing.`,
          });
        }

        if (h24Change !== null || d7Change !== null) {
          const refMove = d7Change ?? h24Change ?? 0;
          const periodText =
            d7Change !== null
              ? `${d7Change >= 0 ? "+" : ""}${d7Change.toFixed(2)}% over 7d`
              : `${h24Change! >= 0 ? "+" : ""}${h24Change!.toFixed(2)}% over 24h`;
          analysisSignals.push({
            label: "Price Trend",
            status: refMove >= 0 ? "good" : refMove >= -5 ? "neutral" : "warn",
            detail: `${symbol} is ${periodText}${
              d30Change !== null
                ? ` (${d30Change >= 0 ? "+" : ""}${d30Change.toFixed(2)}% over 30d).`
                : "."
            }`,
          });
        }

        analysisSignals.push({
          label: "Solana Pool Depth",
          status:
            liquidityUsd === null
              ? "warn"
              : liquidityUsd >= 250_000
              ? "good"
              : liquidityUsd >= 50_000
              ? "warn"
              : "bad",
          detail:
            liquidityUsd === null
              ? "DEX liquidity telemetry unavailable; Jupiter routes across active Solana venues."
              : `$${Math.round(liquidityUsd).toLocaleString("en-US")} onchain pool liquidity with ${
                  volume24hUsd !== null
                    ? `$${Math.round(volume24hUsd).toLocaleString("en-US")} 24h volume`
                    : "active trading"
                }.`,
        });

        if (athUsd !== null && athChangePct !== null) {
          analysisSignals.push({
            label: "Distance from Highs",
            status: Math.abs(athChangePct) <= 10 ? "good" : "neutral",
            detail: `Currently ${athChangePct.toFixed(1)}% from its all-time high of $${athUsd.toLocaleString("en-US")}.`,
          });
        }

        analysisHeadline =
          spreadPct !== null && Math.abs(spreadPct) <= 1.5
            ? `${symbol} tracks ${referenceSymbol || "its underlying asset"} closely on Solana`
            : `${symbol} live RWA overview & Solana DEX execution`;
      } else {
        if (shield) {
          analysisHeadline = shield.verdictTitle;
          analysisSignals.push({
            label: "SAPA Shield Verdict",
            status:
              shield.verdict === "SAFE"
                ? "good"
                : shield.verdict === "CAUTION"
                ? "warn"
                : "bad",
            detail: shield.verdictSummary,
          });
        }

        analysisSignals.push({
          label: "Liquidity & Exit Depth",
          status:
            liquidityUsd === null
              ? "bad"
              : liquidityUsd >= 100_000
              ? "good"
              : liquidityUsd >= 20_000
              ? "warn"
              : "bad",
          detail:
            liquidityUsd === null
              ? "No active DEX pool liquidity recorded."
              : `$${Math.round(liquidityUsd).toLocaleString("en-US")} active pool liquidity on Solana.`,
        });

        if (shield && shield.recentSellVolumeSharePct !== null) {
          const sellPct = shield.recentSellVolumeSharePct;
          analysisSignals.push({
            label: "Recent Order Flow",
            status: sellPct <= 55 ? "good" : sellPct <= 75 ? "neutral" : "warn",
            detail: `${shield.recentBuysCount} buys vs ${shield.recentSellsCount} sells (${sellPct.toFixed(0)}% sell-side volume).`,
          });
        }

        if (top10HolderPct !== null) {
          analysisSignals.push({
            label: "Supply Distribution",
            status:
              top10HolderPct <= 45 ? "good" : top10HolderPct <= 70 ? "warn" : "bad",
            detail: `Top 10 wallets control ${top10HolderPct.toFixed(1)}% of token supply.`,
          });
        }
      }

      let rwaProfile: RwaProfile | null = null;
      if (kind === "stock" || kind === "commodity") {
        rwaProfile = await getRwaProfileForAssetCached({
          referenceSymbol,
          symbol,
          name,
          kind,
        }).catch(() => null);
      }

      if (rwaProfile?.globalTokenizedMarketCapUsd) {
        const mcDelta =
          rwaProfile.marketCapChange24hPct !== null
            ? ` (${rwaProfile.marketCapChange24hPct >= 0 ? "+" : ""}${rwaProfile.marketCapChange24hPct.toFixed(2)}% 24h)`
            : "";
        const volText =
          rwaProfile.globalTokenizedVolume24hUsd !== null
            ? ` with $${Math.round(rwaProfile.globalTokenizedVolume24hUsd).toLocaleString("en-US")} in 24h global volume`
            : "";
        analysisSignals.push({
          label: "Global Tokenized Footprint",
          status:
            rwaProfile.marketCapChange24hPct !== null && rwaProfile.marketCapChange24hPct > 0
              ? "good"
              : "neutral",
          detail: `${rwaProfile.name} carries $${Math.round(
            rwaProfile.globalTokenizedMarketCapUsd
          ).toLocaleString("en-US")} in tokenized market cap globally${mcDelta}${volText}.`,
        });
      }

      const social = buildAssetSocialProfile({
        mint,
        symbol,
        coingeckoCoinId,
        infoAttr,
        coinDetail,
      });

      const rawWebsite =
        social.resources.websites[0] ||
        null;
      const twitterHandle = social.channels.twitterHandle;
      const telegramHandle = social.channels.telegramHandle;

      return {
        mint,
        kind,
        assetClass: matchedStock?.assetClass,
        symbol,
        name,
        imageUrl,
        bannerImageUrl: infoAttr?.banner_image_url || null,
        decimals:
          matchedStock?.decimals ??
          matchedCommodity?.decimals ??
          shield?.decimals ??
          meta?.decimals ??
          infoAttr?.decimals ??
          6,
        coingeckoCoinId,
        verified: Boolean(
          matchedStock || matchedCommodity || coingeckoCoinId || infoAttr?.gt_verified
        ),
        issuer: matchedStock?.issuer || matchedCommodity?.issuer || null,
        categories: Array.from(
          new Set([...(coinDetail?.categories || []), ...(infoAttr?.categories || [])])
        ).slice(0, 6),
        description:
          cleanDescriptionText(coinDetail?.description?.en) ||
          cleanDescriptionText(infoAttr?.description) ||
          null,
        links: {
          website: rawWebsite,
          twitter: twitterHandle
            ? `https://x.com/${twitterHandle.replace(/^@/, "")}`
            : null,
          telegram: telegramHandle
            ? `https://t.me/${telegramHandle.replace(/^@/, "")}`
            : null,
          discord: infoAttr?.discord_url || null,
          solscan: `https://solscan.io/token/${mint}`,
          coingecko: coingeckoCoinId
            ? `https://www.coingecko.com/en/coins/${coingeckoCoinId}`
            : null,
        },
        priceUsd,
        referenceSymbol,
        referencePriceUsd,
        spreadPct,
        priceChangePct: {
          m5: meta?.priceChangePct.m5 ?? matchedCommodity?.priceChangePct.m5 ?? null,
          h1: meta?.priceChangePct.h1 ?? matchedCommodity?.priceChangePct.h1 ?? null,
          h6: meta?.priceChangePct.h6 ?? matchedCommodity?.priceChangePct.h6 ?? null,
          h24: h24Change,
          d7: d7Change,
          d30: d30Change,
        },
        high24hUsd: coinDetail?.market_data?.high_24h?.usd ?? null,
        low24hUsd: coinDetail?.market_data?.low_24h?.usd ?? null,
        athUsd,
        athChangePct,
        marketCapUsd,
        fdvUsd,
        volume24hUsd,
        liquidityUsd,
        circulatingSupply: coinDetail?.market_data?.circulating_supply ?? null,
        totalSupply: coinDetail?.market_data?.total_supply ?? null,
        poolAddress:
          matchedStock?.topPoolAddress ??
          meta?.topPoolAddress ??
          shield?.poolAddress ??
          null,
        poolName: shield?.poolName ?? null,
        poolCreatedAt:
          matchedCommodity?.poolCreatedAt ??
          meta?.poolCreatedAt ??
          shield?.poolCreatedAt ??
          null,
        gtScore,
        gtScoreDetails: infoAttr?.gt_score_details
          ? {
              pool: toNum(infoAttr.gt_score_details.pool),
              transaction: toNum(infoAttr.gt_score_details.transaction),
              creation: toNum(infoAttr.gt_score_details.creation),
              info: toNum(infoAttr.gt_score_details.info),
              holders: toNum(infoAttr.gt_score_details.holders),
            }
          : null,
        holdersCount: shield?.holdersCount ?? infoAttr?.holders?.count ?? null,
        top10HolderPct,
        developerHoldingPct: toNum(infoAttr?.developer_holding_percentage),
        shield,
        analysisHeadline,
        analysisSignals,
        rwaProfile,
        social,
        assetNews,
        marketPulseNews,
        updatedAt: new Date().toISOString(),
      };
    }
  );

  if (value.shield) {
    const shieldWithHistory = await attachAndRecordShieldHistory(value.shield);
    return {
      data: {
        ...value,
        shield: shieldWithHistory,
      },
      cacheStatus,
    };
  }

  return { data: value, cacheStatus };
}

export async function getAssetFullDetail(
  mint: string,
  hintKind?: AssetKind
): Promise<AssetDetailResponse> {
  const { data } = await getAssetFullDetailCached(mint, hintKind);
  return data;
}

/**
 * Fetch real historical OHLCV candles or CoinGecko market chart prices for an asset.
 */
export async function getAssetChartCached(
  mint: string,
  range: ChartRangeKey,
  poolAddressHint?: string | null,
  coingeckoCoinIdHint?: string | null
): Promise<{ data: AssetChartResponse; cacheStatus: CacheStatus }> {
  const ttlSeconds = range === "1h" || range === "24h" ? 120 : 300;
  const cacheKey = `sapa:asset-chart:v1:${mint}:${range}`;

  const { value, cacheStatus } = await cachedFetchWithMeta<AssetChartResponse>(
    cacheKey,
    ttlSeconds,
    async () => {
      let poolAddress = poolAddressHint?.trim() || null;
      let coingeckoCoinId = coingeckoCoinIdHint?.trim() || null;

      if (!poolAddress || !coingeckoCoinId) {
        const metaMap = await getTokensMultiMetadata([mint]).catch(
          () => ({} as Record<string, TokenMultiMeta>)
        );
        const meta = metaMap[mint];
        if (!poolAddress) poolAddress = meta?.topPoolAddress || null;
        if (!coingeckoCoinId) coingeckoCoinId = meta?.coingeckoCoinId || null;
      }

      const ohlcvParams: Record<
        ChartRangeKey,
        { timeframe: "minute" | "hour" | "day"; aggregate: number; limit: number; days: number }
      > = {
        "1h": { timeframe: "minute", aggregate: 5, limit: 24, days: 1 },
        "24h": { timeframe: "minute", aggregate: 15, limit: 96, days: 1 },
        "7d": { timeframe: "hour", aggregate: 4, limit: 42, days: 7 },
        "30d": { timeframe: "day", aggregate: 1, limit: 30, days: 30 },
        "90d": { timeframe: "day", aggregate: 1, limit: 90, days: 90 },
      };

      const cfg = ohlcvParams[range];
      let points: ChartCandlePoint[] = [];
      let source: AssetChartResponse["source"] = "pool_ohlcv";

      if (poolAddress && range !== "90d") {
        interface OhlcvResp {
          data?: {
            attributes?: {
              ohlcv_list?: Array<[number, number, number, number, number, number]>;
            };
          };
        }
        try {
          const resp = await rawCgFetch<OhlcvResp>(
            `/onchain/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/${
              cfg.timeframe
            }?aggregate=${cfg.aggregate}&limit=${cfg.limit}`
          );
          const rawList = resp.data?.attributes?.ohlcv_list || [];
          points = rawList
            .map(([ts, o, h, l, c, v]) => ({
              timestamp: ts * 1000,
              open: Number(o),
              high: Number(h),
              low: Number(l),
              close: Number(c),
              volume: Number(v) || 0,
            }))
            .filter((p) => Number.isFinite(p.close) && p.close > 0)
            .sort((a, b) => a.timestamp - b.timestamp);

          if (range === "1h" && points.length > 13) {
            points = points.slice(-13);
          }
        } catch {
          points = [];
        }
      }

      if (points.length < 3 && coingeckoCoinId) {
        interface MarketChartResp {
          prices?: Array<[number, number]>;
          total_volumes?: Array<[number, number]>;
        }
        try {
          const mc = await rawCgFetch<MarketChartResp>(
            `/coins/${encodeURIComponent(
              coingeckoCoinId
            )}/market_chart?vs_currency=usd&days=${cfg.days}`
          );
          const prices = mc.prices || [];
          const vols = mc.total_volumes || [];
          const cutoff = range === "1h" ? Date.now() - 65 * 60_000 : 0;
          const mapped = prices
            .map(([ts, price], idx) => ({
              timestamp: ts,
              open: price,
              high: price,
              low: price,
              close: price,
              volume: vols[idx]?.[1] ?? 0,
            }))
            .filter((p) => p.timestamp >= cutoff && Number.isFinite(p.close) && p.close > 0);
          if (mapped.length >= 2) {
            points = mapped;
            source = "coin_market_chart";
          }
        } catch {
          // Leave points empty if both pool OHLCV and coin market chart fail
        }
      }

      const startPriceUsd = points[0]?.close ?? null;
      const endPriceUsd = points[points.length - 1]?.close ?? null;
      const changePct =
        startPriceUsd !== null && endPriceUsd !== null && startPriceUsd > 0
          ? ((endPriceUsd - startPriceUsd) / startPriceUsd) * 100
          : null;

      return {
        mint,
        range,
        source,
        points,
        changePct,
        startPriceUsd,
        endPriceUsd,
        updatedAt: new Date().toISOString(),
      };
    }
  );

  return { data: value, cacheStatus };
}

async function getRwaListCached(): Promise<RawRwaListItem[]> {
  return cachedFetch<RawRwaListItem[]>("sapa:rwas-list:v1", 43_200, async () => {
    const raw = await rawCgFetch<RawRwaListItem[]>("/rwas/list");
    return Array.isArray(raw) ? raw : [];
  });
}

async function getRwaProfileForAssetCached(params: {
  referenceSymbol?: string | null;
  symbol: string;
  name: string;
  kind: "stock" | "commodity";
}): Promise<RwaProfile | null> {
  const list = await getRwaListCached();
  const rwaId = resolveRwaIdFromList(list, params);
  if (!rwaId) return null;

  return cachedFetch<RwaProfile | null>(`sapa:rwa-detail:v1:${rwaId}`, 300, async () => {
    const raw = await rawCgFetch<unknown>(
      `/rwas/${encodeURIComponent(rwaId)}?tokenized_market_data=true`
    );
    return parseRwaDetailPayload(raw);
  });
}

async function getSolanaMintMapByCoinIdCached(): Promise<Record<string, string>> {
  return cachedFetch<Record<string, string>>("sapa:cg-solana-mint-map:v1", 21_600, async () => {
    interface RawCoinListRow {
      id?: string;
      platforms?: Record<string, string | null | undefined>;
    }
    const raw = await rawCgFetch<RawCoinListRow[]>("/coins/list?include_platform=true");
    const map: Record<string, string> = {};
    if (!Array.isArray(raw)) return map;

    for (const row of raw) {
      const id = typeof row.id === "string" ? row.id.trim() : "";
      const solMint = typeof row.platforms?.solana === "string" ? row.platforms.solana.trim() : "";
      if (id && solMint.length >= 32) {
        map[id] = solMint;
      }
    }
    return map;
  });
}

/**
 * Fetch CoinGecko Analyst-plan market-wide top gainers & losers filtered to Solana mints.
 */
export async function getSolanaMarketMoversCached(duration: MoverDuration): Promise<{
  data: MarketMoversResponse;
  cacheStatus: CacheStatus;
}> {
  const { value, cacheStatus } = await cachedFetchWithMeta<MarketMoversResponse>(
    `sapa:market-movers:v1:${duration}`,
    180,
    async () => {
      const [solanaMintByCoinId, primaryRaw] = await Promise.all([
        getSolanaMintMapByCoinIdCached(),
        rawCgFetch<unknown>(
          `/coins/top_gainers_losers?vs_currency=usd&duration=${encodeURIComponent(
            duration
          )}&top_coins=1000`
        ),
      ]);

      const initial = buildSolanaMoversList({
        primaryRaw,
        solanaMintByCoinId,
        duration,
        limit: 12,
      });

      let gainers = initial.gainers;
      let losers = initial.losers;

      if (gainers.length < 10 || losers.length < 10) {
        const fallbackRaw = await rawCgFetch<unknown>(
          `/coins/top_gainers_losers?vs_currency=usd&duration=${encodeURIComponent(
            duration
          )}&top_coins=all`
        ).catch(() => null);

        if (fallbackRaw) {
          const merged = buildSolanaMoversList({
            primaryRaw,
            fallbackRaw,
            solanaMintByCoinId,
            duration,
            minFallbackVolumeUsd: 50_000,
            limit: 12,
          });
          gainers = merged.gainers;
          losers = merged.losers;
        }
      }

      return {
        duration,
        gainers,
        losers,
        updatedAt: new Date().toISOString(),
      };
    }
  );

  return { data: value, cacheStatus };
}

/**
 * Fetch CoinGecko Analyst-plan 30D holder growth chart, smart-money top traders,
 * and live whale trades tape for a Solana mint.
 */
export async function getTokenOnchainIntelCached(mint: string): Promise<{
  data: TokenOnchainIntelResponse;
  cacheStatus: CacheStatus;
}> {
  const { value, cacheStatus } = await cachedFetchWithMeta<TokenOnchainIntelResponse>(
    `sapa:onchain-intel:v2:${mint}`,
    120,
    async () => {
      const [holdersRes, tradersRes, whaleRes] = await Promise.allSettled([
        cgFetch<unknown>(`/onchain/networks/solana/tokens/${mint}/holders_chart?days=30`, 300),
        cgFetch<unknown>(`/onchain/networks/solana/tokens/${mint}/top_traders?traders=10`, 300),
        cgFetch<unknown>(
          `/onchain/networks/solana/tokens/${mint}/trades?trade_volume_in_usd_greater_than=1000`,
          120
        ),
      ]);

      const holderGrowth =
        holdersRes.status === "fulfilled"
          ? parseHoldersChartPayload(holdersRes.value)
          : parseHoldersChartPayload(null);
      const smartMoney =
        tradersRes.status === "fulfilled"
          ? parseTopTradersPayload(tradersRes.value, 8)
          : parseTopTradersPayload(null, 8);

      let whaleTrades =
        whaleRes.status === "fulfilled"
          ? parseTokenWhaleTradesPayload(whaleRes.value, mint, 1000, 10)
          : parseTokenWhaleTradesPayload(null, mint, 1000, 10);

      if (whaleTrades.trades.length === 0) {
        const smallerRaw = await cgFetch<unknown>(
          `/onchain/networks/solana/tokens/${mint}/trades?trade_volume_in_usd_greater_than=250`,
          120
        ).catch(() => null);
        if (smallerRaw) {
          whaleTrades = parseTokenWhaleTradesPayload(smallerRaw, mint, 250, 10);
        }
      }

      return {
        mint,
        updatedAt: new Date().toISOString(),
        holderGrowth,
        smartMoney,
        whaleTrades,
      };
    }
  );

  return { data: value, cacheStatus };
}
