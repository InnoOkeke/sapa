"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  AlertCircle,
  BadgeCheck,
  Clock,
  Flame,
  Loader2,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { AlertsPanel } from "@/components/alerts/AlertsPanel";
import {
  AssetTradeModal,
  type TradeAssetTarget,
} from "@/components/markets/AssetTradeModal";
import {
  GlobalTokenSearchPanel,
  type GlobalSolanaSearchResult,
} from "@/components/markets/GlobalTokenSearchPanel";
import { MarketMoversPanel } from "@/components/markets/MarketMoversPanel";
import { StockPegCompareTable } from "@/components/markets/StockPegCompareTable";
import { WatchlistTabSection } from "@/components/markets/WatchlistTabSection";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import { readClientCache, writeClientCache } from "@/lib/client-cache";
import { formatCompactUsd, formatFiat, formatTokenPrice } from "@/lib/currencies";
import {
  filterAndSortCommodities,
  filterAndSortStocks,
  filterAndSortTokens,
  getUsMarketStatus,
  type CommoditySortKey,
  type StockSortKey,
  type TokenMinLiquidity,
  type TokenSortKey,
} from "@/lib/market-utils";
import type {
  MarketCommodityItem,
  MarketMoversResponse,
  MarketTokenItem,
  MoverDuration,
  MultiFiatRates,
  TimeframeKey,
  TokenizedStockItem,
  WalletHolding,
  WalletSummaryResponse,
  WatchlistEntry,
} from "@/lib/types";
import { cn, formatCompactAge } from "@/lib/utils";

type MarketTab = "watchlist" | "tokens" | "stocks" | "commodities";
type TokenMode = "trending" | "top_traded" | "new_pools" | "safe_gems" | "movers";
type StockClassFilter = "all" | "equity" | "etf";
type CommodityIssuerFilter = "all" | "ondo" | "xstocks";

const TIMEFRAMES: Array<{ key: TimeframeKey; label: string }> = [
  { key: "h24", label: "24h" },
  { key: "h6", label: "6h" },
  { key: "h1", label: "1h" },
  { key: "m5", label: "5m" },
];

function ChangePctLabel({ pct }: { pct: number | null | undefined }) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return <span className="font-mono-num text-[11px] text-[#655F56]">—</span>;
  }
  const positive = pct >= 0;
  return (
    <span
      className={cn(
        "font-mono-num text-[11px] font-bold",
        positive ? "text-[#156141]" : "text-[#A62626]"
      )}
    >
      {positive ? "+" : ""}
      {pct.toFixed(2)}%
    </span>
  );
}

function MarketsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { publicKey, connected } = useWallet();
  const { currency } = useCurrency();

  const paramTab = searchParams.get("tab");
  const initialTab: MarketTab =
    paramTab === "watchlist" ||
    paramTab === "stocks" ||
    paramTab === "commodities" ||
    paramTab === "tokens"
      ? paramTab
      : "tokens";

  const [activeTab, setActiveTab] = useState<MarketTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState("");
  const [timeframe, setTimeframe] = useState<TimeframeKey>("h24");
  const [tokenMode, setTokenMode] = useState<TokenMode>("trending");
  const [moverDuration, setMoverDuration] = useState<MoverDuration>("24h");
  const [movers, setMovers] = useState<MarketMoversResponse | null>(() =>
    readClientCache<MarketMoversResponse>("markets:movers:24h")
  );
  const [tokenSort, setTokenSort] = useState<TokenSortKey>("default");
  const [minLiquidity, setMinLiquidity] = useState<TokenMinLiquidity>(0);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [onlyUnder24h, setOnlyUnder24h] = useState(false);
  const [ageReferenceMs, setAgeReferenceMs] = useState<number>(() => Date.now());
  const [stockFilter, setStockFilter] = useState<StockClassFilter>("all");
  const [stockSort, setStockSort] = useState<StockSortKey>("default");
  const [showStockCompare, setShowStockCompare] = useState(false);
  const [commodityFilter, setCommodityFilter] = useState<CommodityIssuerFilter>("all");
  const [commoditySort, setCommoditySort] = useState<CommoditySortKey>("default");
  const [usMarketStatus] = useState(() => getUsMarketStatus());

  const [rates, setRates] = useState<MultiFiatRates | null>(() =>
    readClientCache<MultiFiatRates>("rates")
  );
  const [tokens, setTokens] = useState<MarketTokenItem[]>(
    () => readClientCache<MarketTokenItem[]>("markets:tokens:trending") || []
  );
  const [stocks, setStocks] = useState<TokenizedStockItem[]>(
    () => readClientCache<TokenizedStockItem[]>("markets:stocks:v2") || []
  );
  const [commodities, setCommodities] = useState<MarketCommodityItem[]>(
    () => readClientCache<MarketCommodityItem[]>("markets:commodities") || []
  );
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>([]);
  const [holdings, setHoldings] = useState<WalletHolding[]>([]);
  const [loadedWallet, setLoadedWallet] = useState("");

  const [loadingTab, setLoadingTab] = useState(false);
  const [tabError, setTabError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [togglingMint, setTogglingMint] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  const [globalResults, setGlobalResults] = useState<GlobalSolanaSearchResult[]>([]);
  const [searchingGlobal, setSearchingGlobal] = useState(false);
  const [globalSearchQueryDone, setGlobalSearchQueryDone] = useState("");

  const [tradeModal, setTradeModal] = useState<{
    asset: TradeAssetTarget;
    side: "buy" | "sell";
  } | null>(null);

  const walletAddress = connected && publicKey ? publicKey.toBase58() : "";

  useEffect(() => {
    if (readClientCache<MultiFiatRates>("rates")) return;
    fetch("/api/rates")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: MultiFiatRates | null) => {
        if (data) {
          setRates(data);
          writeClientCache("rates", data, 60_000);
        }
      })
      .catch(() => {});
  }, []);

  const refreshWalletState = useCallback(async (addr: string) => {
    if (!addr) {
      setHoldings([]);
      setLoadedWallet("");
      setWatchlist([]);
      return;
    }
    const [walletRes, watchRes] = await Promise.all([
      fetch(`/api/wallet/${encodeURIComponent(addr)}`, { cache: "no-store" }).catch(() => null),
      fetch(`/api/watchlist?wallet=${encodeURIComponent(addr)}`, { cache: "no-store" }).catch(
        () => null
      ),
    ]);
    if (walletRes && walletRes.ok) {
      const wJson = (await walletRes.json()) as WalletSummaryResponse;
      setHoldings(wJson.holdings || []);
      setLoadedWallet(addr);
    }
    if (watchRes && watchRes.ok) {
      const wlJson = (await watchRes.json()) as { items?: WatchlistEntry[] };
      setWatchlist(wlJson.items || []);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void refreshWalletState(walletAddress);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [walletAddress, refreshWalletState]);

  const loadTokens = useCallback(async (mode: Exclude<TokenMode, "movers">, force = false) => {
    const cacheKey = `markets:tokens:${mode}`;
    if (!force) {
      const cached = readClientCache<MarketTokenItem[]>(cacheKey);
      if (cached) {
        setTokens(cached);
        setTabError(null);
        return;
      }
    }
    setLoadingTab(true);
    setTabError(null);
    try {
      const res = await fetch(`/api/markets/tokens?mode=${mode}`, {
        cache: force ? "no-store" : "default",
      });
      const json = (await res.json()) as {
        updatedAt?: string;
        tokens?: MarketTokenItem[];
        error?: string;
      };
      if (!res.ok || !json.tokens) {
        throw new Error(json.error || "Could not load Solana market tokens.");
      }
      setTokens(json.tokens);
      setLastUpdatedAt(json.updatedAt || new Date().toISOString());
      writeClientCache(cacheKey, json.tokens, 90_000);
    } catch (err) {
      setTabError(err instanceof Error ? err.message : "Failed to load tokens.");
    } finally {
      setLoadingTab(false);
    }
  }, []);

  const loadMovers = useCallback(async (duration: MoverDuration, force = false) => {
    const cacheKey = `markets:movers:${duration}`;
    if (!force) {
      const cached = readClientCache<MarketMoversResponse>(cacheKey);
      if (cached) {
        setMovers(cached);
        setTabError(null);
        return;
      }
    }
    setLoadingTab(true);
    setTabError(null);
    try {
      const res = await fetch(`/api/markets/movers?duration=${duration}`, {
        cache: force ? "no-store" : "default",
      });
      const json = (await res.json()) as MarketMoversResponse & { error?: string };
      if (!res.ok || !json.gainers) {
        throw new Error(json.error || "Could not load Solana market movers.");
      }
      setMovers(json);
      setLastUpdatedAt(json.updatedAt || new Date().toISOString());
      writeClientCache(cacheKey, json, 120_000);
    } catch (err) {
      setTabError(err instanceof Error ? err.message : "Failed to load market movers.");
    } finally {
      setLoadingTab(false);
    }
  }, []);

  const loadStocks = useCallback(async (force = false) => {
    const cacheKey = "markets:stocks:v2";
    if (!force) {
      const cached = readClientCache<TokenizedStockItem[]>(cacheKey);
      if (cached) {
        setStocks(cached);
        setTabError(null);
        return;
      }
    }
    setLoadingTab(true);
    setTabError(null);
    try {
      const res = await fetch("/api/stocks", {
        cache: force ? "no-store" : "default",
      });
      const json = (await res.json()) as {
        updatedAt?: string;
        stocks?: TokenizedStockItem[];
        error?: string;
      };
      if (!res.ok || !json.stocks) {
        throw new Error(json.error || "Could not load Solana tokenized stocks.");
      }
      setStocks(json.stocks);
      setLastUpdatedAt(json.updatedAt || new Date().toISOString());
      writeClientCache(cacheKey, json.stocks, 180_000);
    } catch (err) {
      setTabError(err instanceof Error ? err.message : "Failed to load stocks.");
    } finally {
      setLoadingTab(false);
    }
  }, []);

  const loadCommodities = useCallback(async (force = false) => {
    const cacheKey = "markets:commodities";
    if (!force) {
      const cached = readClientCache<MarketCommodityItem[]>(cacheKey);
      if (cached) {
        setCommodities(cached);
        setTabError(null);
        return;
      }
    }
    setLoadingTab(true);
    setTabError(null);
    try {
      const res = await fetch("/api/markets/commodities", {
        cache: force ? "no-store" : "default",
      });
      const json = (await res.json()) as {
        updatedAt?: string;
        commodities?: MarketCommodityItem[];
        error?: string;
      };
      if (!res.ok || !json.commodities) {
        throw new Error(json.error || "Could not load Solana tokenized commodities.");
      }
      setCommodities(json.commodities);
      setLastUpdatedAt(json.updatedAt || new Date().toISOString());
      writeClientCache(cacheKey, json.commodities, 180_000);
    } catch (err) {
      setTabError(err instanceof Error ? err.message : "Failed to load commodities.");
    } finally {
      setLoadingTab(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      if (activeTab === "tokens") {
        if (tokenMode === "movers") {
          void loadMovers(moverDuration);
        } else {
          void loadTokens(tokenMode);
        }
      } else if (activeTab === "stocks") {
        void loadStocks();
      } else if (activeTab === "commodities") {
        void loadCommodities();
      } else if (activeTab === "watchlist" && walletAddress) {
        void refreshWalletState(walletAddress);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    tokenMode,
    moverDuration,
    walletAddress,
    loadTokens,
    loadMovers,
    loadStocks,
    loadCommodities,
    refreshWalletState,
  ]);

  useEffect(() => {
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (tradeModal) return;
      if (activeTab === "tokens") {
        if (tokenMode === "movers") void loadMovers(moverDuration, true);
        else void loadTokens(tokenMode, true);
      } else if (activeTab === "stocks") void loadStocks(true);
      else if (activeTab === "commodities") void loadCommodities(true);
    }, 120_000);
    return () => clearInterval(id);
  }, [
    activeTab,
    loadCommodities,
    loadMovers,
    loadStocks,
    loadTokens,
    moverDuration,
    tokenMode,
    tradeModal,
  ]);

  const trimmedQuery = searchQuery.trim();
  const isMintSearch = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmedQuery);

  useEffect(() => {
    if (trimmedQuery.length < 2 || isMintSearch) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingGlobal(true);
      try {
        const res = await fetch(
          `/api/tokens/search?q=${encodeURIComponent(trimmedQuery)}`
        );
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { results?: GlobalSolanaSearchResult[] };
        if (!cancelled) {
          setGlobalResults(json.results || []);
          setGlobalSearchQueryDone(trimmedQuery);
        }
      } catch {
        // Ignore silent background search failures
      } finally {
        if (!cancelled) setSearchingGlobal(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isMintSearch, trimmedQuery]);

  const holdingsByMint = useMemo(() => {
    const map = new Map<string, WalletHolding>();
    for (const h of holdings) {
      if (h.uiAmount > 0) map.set(h.mint, h);
    }
    return map;
  }, [holdings]);

  const starredMints = useMemo(() => new Set(watchlist.map((w) => w.mint)), [watchlist]);

  const toggleStar = async (item: {
    mint: string;
    kind: "token" | "stock" | "commodity";
    symbol: string;
    name: string;
    imageUrl: string | null;
  }) => {
    if (!walletAddress) {
      setNotice("Connect your wallet to save items to your Neon Watchlist.");
      setTimeout(() => setNotice(null), 3500);
      return;
    }

    const isStarred = starredMints.has(item.mint);
    setTogglingMint(item.mint);
    try {
      if (isStarred) {
        setWatchlist((prev) => prev.filter((w) => w.mint !== item.mint));
        const res = await fetch(
          `/api/watchlist?wallet=${encodeURIComponent(walletAddress)}&mint=${encodeURIComponent(
            item.mint
          )}`,
          { method: "DELETE" }
        );
        if (!res.ok) throw new Error("Failed to remove from Watchlist.");
      } else {
        const res = await fetch("/api/watchlist", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            walletAddress,
            mint: item.mint,
            kind: item.kind,
            symbol: item.symbol,
            name: item.name,
            imageUrl: item.imageUrl,
          }),
        });
        if (!res.ok) throw new Error("Failed to save to Watchlist.");
        await refreshWalletState(walletAddress);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Watchlist update failed.");
      void refreshWalletState(walletAddress);
    } finally {
      setTogglingMint(null);
    }
  };

  const fx = rates?.usdToFiat[currency] ?? 1;
  const toPrice = (usd: number | null | undefined) =>
    usd !== null && usd !== undefined ? formatTokenPrice(usd * fx, currency) : "—";

  const q = trimmedQuery.toLowerCase();

  const filteredTokens = useMemo(
    () =>
      filterAndSortTokens(
        tokens,
        timeframe,
        {
          query: searchQuery,
          minLiquidityUsd: minLiquidity,
          verifiedOnly,
          maxAgeHours: onlyUnder24h ? 24 : null,
          nowMs: ageReferenceMs,
        },
        tokenSort
      ),
    [ageReferenceMs, minLiquidity, onlyUnder24h, searchQuery, timeframe, tokenSort, tokens, verifiedOnly]
  );

  const filteredStocks = useMemo(
    () =>
      filterAndSortStocks(
        stocks,
        timeframe,
        { query: searchQuery, assetClass: stockFilter },
        stockSort
      ),
    [searchQuery, stockFilter, stockSort, stocks, timeframe]
  );

  const filteredCommodities = useMemo(
    () =>
      filterAndSortCommodities(
        commodities,
        timeframe,
        { query: searchQuery, issuerKey: commodityFilter },
        commoditySort
      ),
    [commodities, commodityFilter, commoditySort, searchQuery, timeframe]
  );

  const hasCustomTokenControls =
    tokenSort !== "default" || minLiquidity !== 0 || verifiedOnly || onlyUnder24h;

  const filteredWatchlist = watchlist.filter(
    (w) =>
      !q ||
      w.symbol.toLowerCase().includes(q) ||
      w.name.toLowerCase().includes(q) ||
      w.mint.toLowerCase().includes(q)
  );

  const handleRefresh = () => {
    if (activeTab === "tokens") {
      if (tokenMode === "movers") void loadMovers(moverDuration, true);
      else void loadTokens(tokenMode, true);
    } else if (activeTab === "stocks") void loadStocks(true);
    else if (activeTab === "commodities") void loadCommodities(true);
    else if (walletAddress) void refreshWalletState(walletAddress);
  };

  return (
    <AppShell
      title="Markets"
      subtitle={`Live Solana tokens, US stocks, ETFs, and commodities priced in ${currency} via CoinGecko.`}
    >
      <div className="space-y-4">
        {/* Horizontal Tabs (matching screenshots: Watchlist | Tokens | Stocks | Commodities) */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E5DEC9]">
          <div
            role="tablist"
            aria-label="Market categories"
            className="flex flex-1 items-center gap-5 overflow-x-auto no-scrollbar sm:gap-7"
          >
            {(
              [
                ["watchlist", "Watchlist", true],
                ["tokens", "Tokens", false],
                ["stocks", "Stocks", false],
                ["commodities", "Commodities", false],
              ] as const
            ).map(([key, label, isStar]) => {
              const active = activeTab === key;
              return (
                <button
                  key={key}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={cn(
                    "relative inline-flex shrink-0 cursor-pointer items-center gap-1.5 pb-3 text-sm font-bold transition",
                    active ? "text-[#181613]" : "text-[#655F56] hover:text-[#181613]"
                  )}
                >
                  {isStar && (
                    <Star
                      className={cn(
                        "h-3.5 w-3.5",
                        active ? "fill-[#F4C95D] text-[#D99B16]" : "fill-[#F4C95D]/80 text-[#D99B16]"
                      )}
                    />
                  )}
                  <span>{label}</span>
                  {key === "watchlist" && watchlist.length > 0 && (
                    <span className="font-mono-num rounded-full bg-[#EAE2D3] px-1.5 py-0.5 text-[10px] font-bold text-[#181613]">
                      {watchlist.length}
                    </span>
                  )}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#1B4332]" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="mb-2 flex shrink-0 items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] px-2.5 py-1 text-[10px] font-bold text-[#156141] sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-[#156141]" />
              Live{lastUpdatedAt ? ` · ${new Date(lastUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
            </span>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={loadingTab}
              aria-label="Refresh market feed"
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56] transition hover:text-[#181613]"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loadingTab && "animate-spin")} />
            </button>
          </div>
        </div>

        {/* Search + Mint / Global CoinGecko Search */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="sapa-input flex flex-1 items-center gap-2 bg-[#FBF9F4] px-3.5">
            <Search className="h-4 w-4 shrink-0 text-[#655F56]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search any Solana token on CoinGecko, stock, commodity, or paste mint..."
              className="min-w-0 flex-1 bg-transparent py-2 text-xs text-[#181613] outline-none"
            />
            {searchingGlobal && (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#1B4332]" />
            )}
          </div>
          {isMintSearch && (
            <div className="flex items-center gap-2">
              <Link
                href={`/markets/${encodeURIComponent(trimmedQuery)}`}
                className="sapa-btn-primary px-4 py-2 text-xs"
              >
                View Details
              </Link>
              <Link
                href={`/guard?mint=${encodeURIComponent(trimmedQuery)}`}
                className="sapa-btn-secondary px-4 py-2 text-xs"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#1B4332]" />
                Shield Scan
              </Link>
            </div>
          )}
        </div>

        {/* Live Global CoinGecko Solana Search Results */}
        {trimmedQuery.length >= 2 && !isMintSearch && (
          <GlobalTokenSearchPanel
            trimmedQuery={trimmedQuery}
            searchingGlobal={searchingGlobal}
            globalSearchQueryDone={globalSearchQueryDone}
            globalResults={globalResults}
            starredMints={starredMints}
            togglingMint={togglingMint}
            onToggleStar={toggleStar}
            toPrice={toPrice}
          />
        )}

        {notice && (
          <div className="rounded-2xl border border-[#F4C95D] bg-[#FBF3DC] px-4 py-2.5 text-xs font-semibold text-[#181613]">
            {notice}
          </div>
        )}

        {/* Sub-filters + Timeframe row per tab */}
        {activeTab === "tokens" && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="inline-flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["trending", "Trending"],
                    ["top_traded", "Top Traded"],
                    ["new_pools", "New Pools"],
                    ["safe_gems", "Safe Gems"],
                    ["movers", "Movers"],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTokenMode(m)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 rounded-full px-4 py-1.5 text-xs font-bold transition",
                      tokenMode === m
                        ? "bg-[#181613] text-[#FBF9F4]"
                        : "border border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56] hover:text-[#181613]"
                    )}
                  >
                    {m === "new_pools" && <Sparkles className="h-3 w-3" />}
                    {m === "safe_gems" && <ShieldCheck className="h-3 w-3 text-[#156141]" />}
                    {m === "movers" && <Flame className="h-3 w-3 text-[#C84B31]" />}
                    {label}
                  </button>
                ))}
              </div>

              {tokenMode !== "movers" && (
              <div className="inline-flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] p-1">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf.key}
                    type="button"
                    onClick={() => setTimeframe(tf.key)}
                    className={cn(
                      "font-mono-num cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-bold transition",
                      timeframe === tf.key
                        ? "bg-[#1B4332] text-[#FBF9F4]"
                        : "text-[#655F56] hover:text-[#181613]"
                    )}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>
              )}
            </div>

            {tokenMode !== "movers" && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Sort tokens"
                value={tokenSort}
                onChange={(e) => setTokenSort(e.target.value as TokenSortKey)}
                className="cursor-pointer rounded-full border border-[#E5DEC9] bg-[#FBF9F4] px-3 py-1.5 text-xs font-bold text-[#181613] outline-none focus:border-[#1B4332]"
              >
                <option value="default">Sort: Featured</option>
                <option value="change_desc">Top Gainers ({timeframe.toUpperCase()})</option>
                <option value="change_asc">Top Losers ({timeframe.toUpperCase()})</option>
                <option value="volume_desc">Highest Volume</option>
                <option value="liquidity_desc">Highest Liquidity</option>
                <option value="newest">Newest Pools</option>
              </select>

              <select
                aria-label="Minimum liquidity filter"
                value={minLiquidity}
                onChange={(e) => setMinLiquidity(Number(e.target.value) as TokenMinLiquidity)}
                className="cursor-pointer rounded-full border border-[#E5DEC9] bg-[#FBF9F4] px-3 py-1.5 text-xs font-bold text-[#181613] outline-none focus:border-[#1B4332]"
              >
                <option value={0}>Any Liquidity</option>
                <option value={10000}>Liq $10K+</option>
                <option value={50000}>Liq $50K+</option>
                <option value={250000}>Liq $250K+</option>
              </select>

              <button
                type="button"
                onClick={() => setVerifiedOnly((v) => !v)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-bold transition",
                  verifiedOnly
                    ? "border-[#1B4332] bg-[#E3F1E9] text-[#156141]"
                    : "border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56] hover:text-[#181613]"
                )}
              >
                <BadgeCheck className="h-3.5 w-3.5" />
                Verified
              </button>

              <button
                type="button"
                onClick={() => {
                  setAgeReferenceMs(Date.now());
                  setOnlyUnder24h((v) => !v);
                }}
                className={cn(
                  "cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold transition",
                  onlyUnder24h
                    ? "border-[#1B4332] bg-[#E3F1E9] text-[#156141]"
                    : "border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56] hover:text-[#181613]"
                )}
              >
                &lt; 24h
              </button>

              {hasCustomTokenControls && (
                <button
                  type="button"
                  onClick={() => {
                    setTokenSort("default");
                    setMinLiquidity(0);
                    setVerifiedOnly(false);
                    setOnlyUnder24h(false);
                  }}
                  className="cursor-pointer rounded-full bg-[#EAE2D3] px-3 py-1.5 text-xs font-bold text-[#181613] hover:bg-[#E5DEC9]"
                >
                  Reset
                </button>
              )}
            </div>
            )}
          </div>
        )}

        {activeTab === "stocks" && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="inline-flex items-center gap-1.5">
                {(
                  [
                    ["all", "All"],
                    ["equity", "Equities"],
                    ["etf", "ETFs"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStockFilter(key)}
                    className={cn(
                      "cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold transition",
                      stockFilter === key
                        ? "bg-[#181613] text-[#FBF9F4]"
                        : "border border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56] hover:text-[#181613]"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] p-1">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf.key}
                    type="button"
                    onClick={() => setTimeframe(tf.key)}
                    className={cn(
                      "font-mono-num cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-bold transition",
                      timeframe === tf.key
                        ? "bg-[#1B4332] text-[#FBF9F4]"
                        : "text-[#655F56] hover:text-[#181613]"
                    )}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4] px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                    usMarketStatus.tone === "green"
                      ? "bg-[#E3F1E9] text-[#156141]"
                      : usMarketStatus.tone === "amber"
                      ? "bg-[#F8ECD6] text-[#9A5B13]"
                      : "bg-[#EAE2D3] text-[#655F56]"
                  )}
                >
                  <Clock className="h-3 w-3" />
                  {usMarketStatus.label}
                </span>
                <span className="font-mono-num text-[11px] text-[#655F56]">
                  {usMarketStatus.etTimeLabel} · Solana DEX trades 24/7
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Sort stocks"
                  value={stockSort}
                  onChange={(e) => setStockSort(e.target.value as StockSortKey)}
                  className="cursor-pointer rounded-full border border-[#E5DEC9] bg-[#F4EFE6] px-3 py-1 text-xs font-bold text-[#181613] outline-none focus:border-[#1B4332]"
                >
                  <option value="default">Sort: Featured</option>
                  <option value="change_desc">Top Gainers ({timeframe.toUpperCase()})</option>
                  <option value="change_asc">Top Losers ({timeframe.toUpperCase()})</option>
                  <option value="mcap_desc">Market Cap</option>
                  <option value="spread_asc">Tightest Peg</option>
                  <option value="liquidity_desc">Solana Liquidity</option>
                </select>

                <button
                  type="button"
                  onClick={() => setShowStockCompare((v) => !v)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition",
                    showStockCompare
                      ? "border-[#1B4332] bg-[#1B4332] text-[#FBF9F4]"
                      : "border-[#E5DEC9] bg-[#F4EFE6] text-[#1B4332] hover:border-[#1B4332]/40"
                  )}
                >
                  <Scale className="h-3.5 w-3.5" />
                  Compare Pegs
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === "commodities" && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="inline-flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["all", "All"],
                    ["ondo", "Ondo"],
                    ["xstocks", "xStocks"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCommodityFilter(key)}
                    className={cn(
                      "cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold transition",
                      commodityFilter === key
                        ? "bg-[#181613] text-[#FBF9F4]"
                        : "border border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56] hover:text-[#181613]"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] p-1">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf.key}
                    type="button"
                    onClick={() => setTimeframe(tf.key)}
                    className={cn(
                      "font-mono-num cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-bold transition",
                      timeframe === tf.key
                        ? "bg-[#1B4332] text-[#FBF9F4]"
                        : "text-[#655F56] hover:text-[#181613]"
                    )}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Sort commodities"
                value={commoditySort}
                onChange={(e) => setCommoditySort(e.target.value as CommoditySortKey)}
                className="cursor-pointer rounded-full border border-[#E5DEC9] bg-[#FBF9F4] px-3 py-1.5 text-xs font-bold text-[#181613] outline-none focus:border-[#1B4332]"
              >
                <option value="default">Sort: Featured</option>
                <option value="change_desc">Top Gainers ({timeframe.toUpperCase()})</option>
                <option value="change_asc">Top Losers ({timeframe.toUpperCase()})</option>
                <option value="volume_desc">Highest Volume</option>
                <option value="liquidity_desc">Highest Liquidity</option>
              </select>
            </div>
          </div>
        )}

        {tabError && (
          <div className="flex items-center gap-2 rounded-2xl bg-[#F7E2E0] p-4 text-xs text-[#A62626]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{tabError}</span>
          </div>
        )}

        {/* TAB 1: TOKENS */}
        {activeTab === "tokens" && tokenMode === "movers" && (
          <MarketMoversPanel
            duration={moverDuration}
            onDurationChange={setMoverDuration}
            movers={movers}
            loading={loadingTab}
            error={tabError}
            searchQuery={searchQuery}
            currency={currency}
            fx={fx}
            starredMints={starredMints}
            togglingMint={togglingMint}
            onToggleStar={toggleStar}
            onBuy={(asset) => setTradeModal({ asset, side: "buy" })}
          />
        )}

        {activeTab === "tokens" && tokenMode !== "movers" && (
          <section className="sapa-card overflow-hidden">
            {tokenMode === "new_pools" && (
              <div className="flex items-center gap-2 border-b border-[#E5DEC9] bg-[#F8ECD6]/75 px-3 py-2 text-[11px] font-semibold text-[#9A5B13] sm:px-5">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Freshly launched Solana pools via CoinGecko. Tap any token to inspect SAPA
                  Shield before swapping.
                </span>
              </div>
            )}
            {tokenMode === "safe_gems" && (
              <div className="flex items-center gap-2 border-b border-[#E5DEC9] bg-[#E3F1E9]/70 px-3 py-2 text-[11px] font-semibold text-[#156141] sm:px-5">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>
                  CoinGecko Megafilter: Solana pools with GT Score &ge; 75, Liquidity &ge;
                  $50K, and 24h Volume &ge; $25K.
                </span>
              </div>
            )}
            <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,0.85fr)] items-center gap-2 border-b border-[#E5DEC9] bg-[#EAE2D3]/45 px-3 py-2.5 text-[11px] font-bold text-[#655F56] sm:px-5">
              <span>Token</span>
              <span className="text-right">Price / Δ%</span>
              <span className="text-right">Vol / Liq</span>
            </div>

            {loadingTab && tokens.length === 0 ? (
              <div className="space-y-2 p-4">
                <div className="h-12 animate-pulse rounded-xl bg-[#EAE2D3]/60" />
                <div className="h-12 animate-pulse rounded-xl bg-[#EAE2D3]/60" />
                <div className="h-12 animate-pulse rounded-xl bg-[#EAE2D3]/60" />
              </div>
            ) : filteredTokens.length === 0 ? (
              <p className="p-6 text-center text-xs text-[#655F56]">
                No Solana pools matched your filter.
              </p>
            ) : (
              <div className="divide-y divide-[#E5DEC9]/70">
                {filteredTokens.map((t) => {
                  const starred = starredMints.has(t.mint);
                  const pct = t.priceChangePct[timeframe];
                  const vol = t.volumeUsd[timeframe];
                  return (
                    <div
                      key={t.mint}
                      onClick={() =>
                        router.push(`/markets/${encodeURIComponent(t.mint)}?kind=token`)
                      }
                      className="grid cursor-pointer grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,0.85fr)] items-center gap-2 px-3 py-3 transition hover:bg-[#F4EFE6]/70 sm:px-5"
                    >
                      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                        <button
                          type="button"
                          disabled={togglingMint === t.mint}
                          aria-label={starred ? `Remove ${t.symbol} from watchlist` : `Star ${t.symbol}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void toggleStar({
                              mint: t.mint,
                              kind: "token",
                              symbol: t.symbol,
                              name: t.name,
                              imageUrl: t.imageUrl,
                            });
                          }}
                          className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#655F56] transition hover:bg-[#EAE2D3]"
                        >
                          <Star
                            className={cn(
                              "h-4 w-4",
                              starred ? "fill-[#F4C95D] text-[#D99B16]" : "text-[#655F56]/70"
                            )}
                          />
                        </button>

                        {t.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={t.imageUrl}
                            alt={t.symbol}
                            className="h-9 w-9 shrink-0 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] object-cover"
                          />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-[11px] font-bold text-[#181613]">
                            {t.symbol.slice(0, 3)}
                          </div>
                        )}

                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="truncate text-xs font-extrabold text-[#181613] sm:text-sm">
                              {t.symbol}
                            </span>
                            {t.verified && (
                              <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#156141]" />
                            )}
                          </div>
                          <p className="font-mono-num text-[11px] text-[#655F56]">
                            {formatCompactAge(t.poolCreatedAt)}
                          </p>
                        </div>
                      </div>

                      <div className="text-right">
                        <p className="font-mono-num text-xs font-bold text-[#181613] sm:text-sm">
                          {toPrice(t.priceUsd)}
                        </p>
                        <ChangePctLabel pct={pct} />
                      </div>

                      <div className="text-right">
                        <p className="font-mono-num text-xs font-bold text-[#181613] sm:text-sm">
                          {vol !== null ? formatCompactUsd(vol) : "—"}
                        </p>
                        <p className="font-mono-num text-[11px] text-[#655F56]">
                          {t.liquidityUsd !== null ? formatCompactUsd(t.liquidityUsd) : "—"}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: STOCKS */}
        {activeTab === "stocks" && (
          <div className="space-y-4">
            {showStockCompare && (
              <StockPegCompareTable
                stocks={filteredStocks}
                usMarketStatus={usMarketStatus}
                toPrice={toPrice}
              />
            )}

            <section className="sapa-card overflow-hidden">
            <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,0.85fr)_auto] items-center gap-2 border-b border-[#E5DEC9] bg-[#EAE2D3]/45 px-3 py-2.5 text-[11px] font-bold text-[#655F56] sm:grid-cols-[minmax(0,1.5fr)_minmax(0,0.9fr)_minmax(0,0.7fr)_auto] sm:px-5">
              <span>Company</span>
              <span className="text-right">Price / Δ%</span>
              <span className="hidden text-right sm:block">MC</span>
              <span className="text-right">Trade</span>
            </div>

            {loadingTab && stocks.length === 0 ? (
              <div className="space-y-2 p-4">
                <div className="h-14 animate-pulse rounded-xl bg-[#EAE2D3]/60" />
                <div className="h-14 animate-pulse rounded-xl bg-[#EAE2D3]/60" />
                <div className="h-14 animate-pulse rounded-xl bg-[#EAE2D3]/60" />
              </div>
            ) : filteredStocks.length === 0 ? (
              <p className="p-6 text-center text-xs text-[#655F56]">
                No tokenized stocks matched your filter.
              </p>
            ) : (
              <div className="divide-y divide-[#E5DEC9]/70">
                {filteredStocks.map((stock) => {
                  const starred = starredMints.has(stock.solanaMint);
                  const held = holdingsByMint.get(stock.solanaMint) || null;
                  const targetAsset: TradeAssetTarget = {
                    mint: stock.solanaMint,
                    symbol: stock.symbol,
                    name: stock.name,
                    imageUrl: stock.imageUrl,
                    decimals: stock.decimals,
                    priceUsd: stock.onchainPriceUsd,
                    kindLabel: stock.assetClass === "etf" ? "ETF" : stock.issuer,
                  };

                  return (
                    <div
                      key={stock.id}
                      onClick={() =>
                        router.push(
                          `/markets/${encodeURIComponent(stock.solanaMint)}?kind=stock`
                        )
                      }
                      className="grid cursor-pointer grid-cols-[minmax(0,1.4fr)_minmax(0,0.85fr)_auto] items-center gap-2 px-3 py-3 transition hover:bg-[#F4EFE6]/70 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,0.9fr)_minmax(0,0.7fr)_auto] sm:px-5"
                    >
                      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                        <button
                          type="button"
                          disabled={togglingMint === stock.solanaMint}
                          aria-label={starred ? `Remove ${stock.symbol}` : `Star ${stock.symbol}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void toggleStar({
                              mint: stock.solanaMint,
                              kind: "stock",
                              symbol: stock.symbol,
                              name: stock.name,
                              imageUrl: stock.imageUrl,
                            });
                          }}
                          className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#655F56] transition hover:bg-[#EAE2D3]"
                        >
                          <Star
                            className={cn(
                              "h-4 w-4",
                              starred ? "fill-[#F4C95D] text-[#D99B16]" : "text-[#655F56]/70"
                            )}
                          />
                        </button>

                        {stock.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={stock.imageUrl}
                            alt={stock.symbol}
                            className="h-9 w-9 shrink-0 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] object-cover"
                          />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-[11px] font-bold text-[#181613]">
                            {stock.referenceSymbol.slice(0, 3)}
                          </div>
                        )}

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-extrabold text-[#181613] sm:text-sm">
                              {stock.symbol}
                            </span>
                            {held && (
                              <span className="rounded-full bg-[#E3F1E9] px-1.5 py-0.5 text-[9px] font-bold text-[#156141]">
                                Held
                              </span>
                            )}
                            {stock.spreadPct !== null && (
                              <span
                                className={cn(
                                  "font-mono-num hidden rounded-full px-1.5 py-0.5 text-[9px] font-bold sm:inline-block",
                                  Math.abs(stock.spreadPct) <= 0.5
                                    ? "bg-[#E3F1E9] text-[#156141]"
                                    : Math.abs(stock.spreadPct) <= 1.5
                                    ? "bg-[#F8ECD6] text-[#9A5B13]"
                                    : "bg-[#F7E2E0] text-[#A62626]"
                                )}
                              >
                                vs {stock.referenceSymbol} {stock.spreadPct >= 0 ? "+" : ""}
                                {stock.spreadPct.toFixed(2)}%
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[11px] text-[#655F56]">{stock.name}</p>
                        </div>
                      </div>

                      <div className="text-right">
                        <p className="font-mono-num text-xs font-bold text-[#181613] sm:text-sm">
                          {toPrice(stock.onchainPriceUsd)}
                        </p>
                        <ChangePctLabel
                          pct={
                            stock.priceChangePct?.[timeframe] ??
                            (timeframe === "h24" ? stock.priceChange24hPct : null)
                          }
                        />
                      </div>

                      <div className="hidden text-right sm:block">
                        <p className="font-mono-num text-xs font-bold text-[#181613]">
                          {stock.marketCapUsd !== null
                            ? formatCompactUsd(stock.marketCapUsd)
                            : "—"}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTradeModal({ asset: targetAsset, side: "buy" });
                          }}
                          className="sapa-btn-primary min-h-[32px] px-3 py-1 text-[11px]"
                        >
                          Buy
                        </button>
                        {held && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTradeModal({ asset: targetAsset, side: "sell" });
                            }}
                            className="inline-flex min-h-[32px] cursor-pointer items-center justify-center rounded-full border border-[#C84B31]/35 bg-[#F7E2E0] px-3 py-1 text-[11px] font-bold text-[#C84B31] transition hover:bg-[#C84B31] hover:text-[#FBF9F4]"
                          >
                            Sell
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
        )}

        {/* TAB 3: COMMODITIES */}
        {activeTab === "commodities" && (
          <section className="sapa-card overflow-hidden">
            <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)_auto] items-center gap-2 border-b border-[#E5DEC9] bg-[#EAE2D3]/45 px-3 py-2.5 text-[11px] font-bold text-[#655F56] sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.85fr)_minmax(0,0.8fr)_auto] sm:px-5">
              <span>Token</span>
              <span className="text-right">Price / Δ%</span>
              <span className="hidden text-right sm:block">Vol / Liq</span>
              <span className="text-right">Trade</span>
            </div>

            {loadingTab && commodities.length === 0 ? (
              <div className="space-y-2 p-4">
                <div className="h-14 animate-pulse rounded-xl bg-[#EAE2D3]/60" />
                <div className="h-14 animate-pulse rounded-xl bg-[#EAE2D3]/60" />
                <div className="h-14 animate-pulse rounded-xl bg-[#EAE2D3]/60" />
              </div>
            ) : filteredCommodities.length === 0 ? (
              <p className="p-6 text-center text-xs text-[#655F56]">
                No tokenized commodities matched your filter.
              </p>
            ) : (
              <div className="divide-y divide-[#E5DEC9]/70">
                {filteredCommodities.map((c) => {
                  const starred = starredMints.has(c.solanaMint);
                  const held = holdingsByMint.get(c.solanaMint) || null;
                  const pct = c.priceChangePct[timeframe];
                  const vol = c.volumeUsd[timeframe];
                  const targetAsset: TradeAssetTarget = {
                    mint: c.solanaMint,
                    symbol: c.symbol,
                    name: c.name,
                    imageUrl: c.imageUrl,
                    decimals: c.decimals,
                    priceUsd: c.priceUsd,
                    kindLabel: c.issuer,
                  };

                  return (
                    <div
                      key={c.id}
                      onClick={() =>
                        router.push(
                          `/markets/${encodeURIComponent(c.solanaMint)}?kind=commodity`
                        )
                      }
                      className="grid cursor-pointer grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)_auto] items-center gap-2 px-3 py-3 transition hover:bg-[#F4EFE6]/70 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.85fr)_minmax(0,0.8fr)_auto] sm:px-5"
                    >
                      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                        <button
                          type="button"
                          disabled={togglingMint === c.solanaMint}
                          aria-label={starred ? `Remove ${c.symbol}` : `Star ${c.symbol}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void toggleStar({
                              mint: c.solanaMint,
                              kind: "commodity",
                              symbol: c.symbol,
                              name: c.name,
                              imageUrl: c.imageUrl,
                            });
                          }}
                          className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#655F56] transition hover:bg-[#EAE2D3]"
                        >
                          <Star
                            className={cn(
                              "h-4 w-4",
                              starred ? "fill-[#F4C95D] text-[#D99B16]" : "text-[#655F56]/70"
                            )}
                          />
                        </button>

                        {c.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={c.imageUrl}
                            alt={c.symbol}
                            className="h-9 w-9 shrink-0 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] object-cover"
                          />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-[11px] font-bold text-[#181613]">
                            {c.symbol.slice(0, 3)}
                          </div>
                        )}

                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="truncate text-xs font-extrabold text-[#181613] sm:text-sm">
                              {c.symbol}
                            </span>
                            <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#156141]" />
                            {held && (
                              <span className="rounded-full bg-[#E3F1E9] px-1.5 py-0.5 text-[9px] font-bold text-[#156141]">
                                Held
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[11px] text-[#655F56]">
                            {c.issuer} · {formatCompactAge(c.poolCreatedAt)}
                          </p>
                        </div>
                      </div>

                      <div className="text-right">
                        <p className="font-mono-num text-xs font-bold text-[#181613] sm:text-sm">
                          {toPrice(c.priceUsd)}
                        </p>
                        <ChangePctLabel pct={pct} />
                      </div>

                      <div className="hidden text-right sm:block">
                        <p className="font-mono-num text-xs font-bold text-[#181613]">
                          {vol !== null ? formatCompactUsd(vol) : "—"}
                        </p>
                        <p className="font-mono-num text-[11px] text-[#655F56]">
                          {c.liquidityUsd !== null ? formatCompactUsd(c.liquidityUsd) : "—"}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTradeModal({ asset: targetAsset, side: "buy" });
                          }}
                          className="sapa-btn-primary min-h-[32px] px-3 py-1 text-[11px]"
                        >
                          Buy
                        </button>
                        {held && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTradeModal({ asset: targetAsset, side: "sell" });
                            }}
                            className="inline-flex min-h-[32px] cursor-pointer items-center justify-center rounded-full border border-[#C84B31]/35 bg-[#F7E2E0] px-3 py-1 text-[11px] font-bold text-[#C84B31] transition hover:bg-[#C84B31] hover:text-[#FBF9F4]"
                          >
                            Sell
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 4: WATCHLIST & ALERTS */}
        {activeTab === "watchlist" &&
          (walletAddress ? (
            <div className="grid items-start gap-5 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <WatchlistTabSection
                  walletAddress={walletAddress}
                  watchlist={filteredWatchlist}
                  holdingsByMint={holdingsByMint}
                  togglingMint={togglingMint}
                  onToggleStar={toggleStar}
                  onSelectTab={(tab) => setActiveTab(tab)}
                  onOpenTrade={(asset, side) => setTradeModal({ asset, side })}
                  toPrice={toPrice}
                />
              </div>
              <div className="lg:col-span-5">
                <AlertsPanel walletAddress={walletAddress} currency={currency} fx={fx} />
              </div>
            </div>
          ) : (
            <WatchlistTabSection
              walletAddress={walletAddress}
              watchlist={filteredWatchlist}
              holdingsByMint={holdingsByMint}
              togglingMint={togglingMint}
              onToggleStar={toggleStar}
              onSelectTab={(tab) => setActiveTab(tab)}
              onOpenTrade={(asset, side) => setTradeModal({ asset, side })}
              toPrice={toPrice}
            />
          ))}

        <p className="text-center text-[11px] text-[#655F56]">
          Live market metrics in {currency} ({formatFiat(fx, currency)} = $1.00). Tap any
          Solana token to run a SAPA Shield check before swapping.
        </p>
      </div>

      <AssetTradeModal
        asset={tradeModal?.asset || null}
        initialSide={tradeModal?.side || "buy"}
        heldHolding={tradeModal ? holdingsByMint.get(tradeModal.asset.mint) || null : null}
        holdings={walletAddress && loadedWallet === walletAddress ? holdings : undefined}
        rates={rates}
        onClose={() => setTradeModal(null)}
        onSuccess={() => void refreshWalletState(walletAddress)}
      />
    </AppShell>
  );
}

export default function MarketsPage() {
  return (
    <Suspense
      fallback={
        <AppShell title="Markets">
          <div className="sapa-card h-64 animate-pulse" />
        </AppShell>
      }
    >
      <MarketsInner />
    </Suspense>
  );
}
