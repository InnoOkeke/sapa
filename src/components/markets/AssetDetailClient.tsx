"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDownUp,
  ArrowLeft,
  BadgeCheck,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  History,
  Info,
  Newspaper,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Wallet,
  X,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PriceAlertModal } from "@/components/alerts/PriceAlertModal";
import { AssetPriceChart } from "@/components/markets/AssetPriceChart";
import {
  AssetTradeModal,
  type TradeAssetTarget,
} from "@/components/markets/AssetTradeModal";
import { StockPegCompareCard } from "@/components/markets/StockPegCompareCard";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import { ShieldGatedSapaSwap } from "@/components/swap/ShieldGatedSapaSwap";
import { readClientCache, writeClientCache } from "@/lib/client-cache";
import { formatCompactUsd, formatFiat, formatTokenPrice } from "@/lib/currencies";
import { getUsMarketStatus } from "@/lib/market-utils";
import type {
  AssetChartResponse,
  AssetDetailResponse,
  AssetKind,
  ChartCandlePoint,
  ChartRangeKey,
  MultiFiatRates,
  WalletHolding,
  WalletSummaryResponse,
  WatchlistEntry,
} from "@/lib/types";
import { cn, formatCompactAge, shortenAddress } from "@/lib/utils";

function ChangeBadge({
  pct,
  label,
}: {
  pct: number | null | undefined;
  label?: string;
}) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return null;
  const positive = pct >= 0;

  return (
    <span
      className={cn(
        "font-mono-num inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold",
        positive ? "bg-[#E3F1E9] text-[#156141]" : "bg-[#F7E2E0] text-[#A62626]"
      )}
    >
      {positive ? "+" : ""}
      {pct.toFixed(2)}%{label ? ` ${label}` : ""}
    </span>
  );
}

type DetailTab = "overview" | "shield" | "analysis" | "news";

/**
 * Rich, tabbed Asset Details screen for any Solana Token, US Stock/ETF, or Commodity.
 */
export function AssetDetailClient({ mint }: { mint: string }) {
  const searchParams = useSearchParams();
  const { publicKey, connected } = useWallet();
  const { currency } = useCurrency();

  const rawHint = searchParams.get("kind");
  const hintKind: AssetKind | undefined =
    rawHint === "stock" || rawHint === "commodity" || rawHint === "token"
      ? rawHint
      : undefined;

  const [detail, setDetail] = useState<AssetDetailResponse | null>(() =>
    readClientCache<AssetDetailResponse>(`asset:${mint}:${hintKind || "auto"}`)
  );
  const [rates, setRates] = useState<MultiFiatRates | null>(() =>
    readClientCache<MultiFiatRates>("rates")
  );
  const [chartRange, setChartRange] = useState<ChartRangeKey>("7d");
  const [chart, setChart] = useState<AssetChartResponse | null>(() =>
    readClientCache<AssetChartResponse>(`chart:${mint}:7d`)
  );
  const [hoverPoint, setHoverPoint] = useState<ChartCandlePoint | null>(null);

  const [loadingDetail, setLoadingDetail] = useState(() => !detail);
  const [loadingChart, setLoadingChart] = useState(() => !chart);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [heldHolding, setHeldHolding] = useState<WalletHolding | null>(null);
  const [walletHoldings, setWalletHoldings] = useState<WalletHolding[] | undefined>(undefined);
  const [isStarred, setIsStarred] = useState(false);
  const [togglingStar, setTogglingStar] = useState(false);
  const [copiedMint, setCopiedMint] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>("overview");
  const [mobileSwapOpen, setMobileSwapOpen] = useState(false);

  const [tradeModalSide, setTradeModalSide] = useState<"buy" | "sell" | null>(null);
  const [alertModalOpen, setAlertModalOpen] = useState(false);
  const [usMarketStatus] = useState(() => getUsMarketStatus());

  const walletAddress = connected && publicKey ? publicKey.toBase58() : "";

  const loadDetailAndRates = useCallback(async () => {
    setDetailError(null);
    if (!readClientCache(`asset:${mint}:${hintKind || "auto"}`)) {
      setLoadingDetail(true);
    }
    try {
      const qs = hintKind ? `?kind=${hintKind}` : "";
      const [detailRes, ratesRes] = await Promise.all([
        fetch(`/api/markets/asset/${encodeURIComponent(mint)}${qs}`),
        fetch("/api/rates"),
      ]);
      const detailJson = (await detailRes.json()) as AssetDetailResponse & { error?: string };
      if (!detailRes.ok) {
        throw new Error(detailJson.error || "Could not load asset details.");
      }
      setDetail(detailJson);
      writeClientCache(`asset:${mint}:${hintKind || "auto"}`, detailJson, 120_000);

      if (ratesRes.ok) {
        const ratesJson = (await ratesRes.json()) as MultiFiatRates;
        setRates(ratesJson);
        writeClientCache("rates", ratesJson, 60_000);
      }
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : "Failed to load asset details.");
    } finally {
      setLoadingDetail(false);
    }
  }, [hintKind, mint]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void loadDetailAndRates();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadDetailAndRates]);

  const loadChart = useCallback(
    async (range: ChartRangeKey, poolHint?: string | null, coinIdHint?: string | null) => {
      const key = `chart:${mint}:${range}`;
      const cached = readClientCache<AssetChartResponse>(key);
      if (cached) {
        setChart(cached);
        setLoadingChart(false);
        return;
      }
      setLoadingChart(true);
      try {
        const params = new URLSearchParams({ range });
        if (poolHint) params.set("pool", poolHint);
        if (coinIdHint) params.set("coinId", coinIdHint);
        const res = await fetch(
          `/api/markets/asset/${encodeURIComponent(mint)}/chart?${params.toString()}`
        );
        if (res.ok) {
          const json = (await res.json()) as AssetChartResponse;
          setChart(json);
          writeClientCache(key, json, 90_000);
        }
      } finally {
        setLoadingChart(false);
      }
    },
    [mint]
  );

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void loadChart(chartRange, detail?.poolAddress, detail?.coingeckoCoinId);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [chartRange, detail?.coingeckoCoinId, detail?.poolAddress, loadChart]);

  const refreshWalletData = useCallback(async (addr: string) => {
    if (!addr) {
      setHeldHolding(null);
      setWalletHoldings(undefined);
      setIsStarred(false);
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
      const list = wJson.holdings || [];
      setWalletHoldings(list);
      const found = list.find((h) => h.mint === mint && h.uiAmount > 0) || null;
      setHeldHolding(found);
    }
    if (watchRes && watchRes.ok) {
      const wlJson = (await watchRes.json()) as { items?: WatchlistEntry[] };
      setIsStarred(Boolean((wlJson.items || []).some((w) => w.mint === mint)));
    }
  }, [mint]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void refreshWalletData(walletAddress);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [walletAddress, refreshWalletData]);

  const toggleStar = async () => {
    if (!detail) return;
    if (!walletAddress) {
      setNotice("Connect your wallet to save assets to your Neon Watchlist.");
      setTimeout(() => setNotice(null), 3200);
      return;
    }
    setTogglingStar(true);
    try {
      if (isStarred) {
        setIsStarred(false);
        await fetch(
          `/api/watchlist?wallet=${encodeURIComponent(walletAddress)}&mint=${encodeURIComponent(mint)}`,
          { method: "DELETE" }
        );
      } else {
        setIsStarred(true);
        await fetch("/api/watchlist", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            walletAddress,
            mint: detail.mint,
            kind: detail.kind,
            symbol: detail.symbol,
            name: detail.name,
            imageUrl: detail.imageUrl,
          }),
        });
      }
    } finally {
      setTogglingStar(false);
    }
  };

  const fx = rates?.usdToFiat[currency] ?? 1;
  const toPrice = useCallback(
    (usd: number | null | undefined) =>
      usd !== null && usd !== undefined ? formatTokenPrice(usd * fx, currency) : "—",
    [currency, fx]
  );

  const displayPriceUsd = hoverPoint?.close ?? detail?.priceUsd ?? null;
  const activeDeltaPct = useMemo(() => {
    if (hoverPoint && chart?.startPriceUsd && chart.startPriceUsd > 0) {
      return ((hoverPoint.close - chart.startPriceUsd) / chart.startPriceUsd) * 100;
    }
    if (chart?.changePct !== null && chart?.changePct !== undefined) {
      return chart.changePct;
    }
    return detail?.priceChangePct.h24 ?? null;
  }, [chart?.changePct, chart?.startPriceUsd, detail?.priceChangePct.h24, hoverPoint]);

  const kindLabel =
    detail?.kind === "stock"
      ? detail.assetClass === "etf"
        ? "Tokenized ETF"
        : "US Stock"
      : detail?.kind === "commodity"
        ? "Commodity"
        : "Solana Token";

  const tradeTarget: TradeAssetTarget | null = detail
    ? {
      mint: detail.mint,
      symbol: detail.symbol,
      name: detail.name,
      imageUrl: detail.imageUrl,
      decimals: detail.decimals,
      priceUsd: detail.priceUsd,
      kindLabel: detail.issuer || kindLabel,
    }
    : null;

  const effectiveTab: DetailTab =
    detail && detail.kind !== "token" && activeTab === "shield" ? "overview" : activeTab;

  const tabs: Array<{ key: DetailTab; label: string }> =
    detail?.kind === "token"
      ? [
        { key: "overview", label: "Overview" },
        { key: "shield", label: "Shield" },
        { key: "analysis", label: "Analysis" },
        { key: "news", label: "News" },
      ]
      : [
        { key: "overview", label: "Overview" },
        { key: "analysis", label: "Analysis" },
        { key: "news", label: "News" },
      ];

  return (
    <AppShell>
      <div className="space-y-5 pb-16 lg:pb-0">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <Link
            href={
              detail?.kind === "stock"
                ? "/markets?tab=stocks"
                : detail?.kind === "commodity"
                  ? "/markets?tab=commodities"
                  : "/markets"
            }
            className="sapa-btn-secondary min-h-[38px] px-4 py-1.5 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Markets
          </Link>

          {detail && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={togglingStar}
                onClick={() => void toggleStar()}
                className={cn(
                  "inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition",
                  isStarred
                    ? "border-[#D99B16]/50 bg-[#FBF3DC] text-[#181613]"
                    : "border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56] hover:text-[#181613]"
                )}
              >
                <Star
                  className={cn(
                    "h-3.5 w-3.5",
                    isStarred ? "fill-[#F4C95D] text-[#D99B16]" : ""
                  )}
                />
                {isStarred ? "Starred" : "Watchlist"}
              </button>

              <button
                type="button"
                onClick={() => setAlertModalOpen(true)}
                className="sapa-btn-secondary min-h-[38px] px-3.5 py-1.5 text-xs"
              >
                <Bell className="h-3.5 w-3.5 text-[#1B4332]" />
                Alert
              </button>

              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(detail.mint);
                  setCopiedMint(true);
                  setTimeout(() => setCopiedMint(false), 1600);
                }}
                className="sapa-btn-secondary font-mono-num min-h-[38px] px-3.5 py-1.5 text-xs"
                title={detail.mint}
              >
                {copiedMint ? (
                  <Check className="h-3.5 w-3.5 text-[#156141]" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-[#655F56]" />
                )}
                {copiedMint ? "Mint Copied" : shortenAddress(detail.mint, 4)}
              </button>

              <button
                type="button"
                onClick={async () => {
                  const origin = window.location.origin;
                  const shareUrl =
                    detail.kind === "token"
                      ? `${origin}/blink?action=solana-action:${encodeURIComponent(
                        `${origin}/api/actions/check/${detail.mint}`
                      )}`
                      : window.location.href;
                  await navigator.clipboard.writeText(shareUrl);
                  setCopiedShare(true);
                  setTimeout(() => setCopiedShare(false), 1800);
                }}
                className="sapa-btn-accent min-h-[38px] px-3.5 py-1.5 text-xs"
              >
                {copiedShare ? <Check className="h-3.5 w-3.5 text-[#156141]" /> : <Share2 className="h-3.5 w-3.5" />}
                {copiedShare ? "Copied" : detail.kind === "token" ? "Share Blink" : "Share"}
              </button>
            </div>
          )}
        </div>

        {notice && (
          <div className="rounded-2xl border border-[#F4C95D] bg-[#FBF3DC] px-4 py-2.5 text-xs font-semibold text-[#181613]">
            {notice}
          </div>
        )}

        {detailError && (
          <div className="flex items-start gap-2.5 rounded-2xl bg-[#F7E2E0] p-4 text-xs text-[#A62626]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">Could not load Solana asset details</p>
              <p className="mt-0.5">{detailError}</p>
            </div>
          </div>
        )}

        {loadingDetail && !detail ? (
          <div className="space-y-4">
            <div className="sapa-card h-36 animate-pulse" />
            <div className="sapa-card h-72 animate-pulse" />
          </div>
        ) : (
          detail && (
            <>
              {/* Hero Header */}
              <section className="sapa-card p-5 sm:p-7">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 items-center gap-3.5">
                    {detail.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={detail.imageUrl}
                        alt={detail.symbol}
                        className="h-14 w-14 shrink-0 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] object-cover"
                      />
                    ) : (
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-sm font-extrabold text-[#181613]">
                        {detail.symbol.slice(0, 3)}
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#181613] sm:text-3xl">
                          {detail.symbol}
                        </h1>
                        {detail.verified && (
                          <BadgeCheck className="h-5 w-5 shrink-0 text-[#156141]" />
                        )}
                        <span className="rounded-full bg-[#EAE2D3] px-2.5 py-0.5 text-[11px] font-bold text-[#181613]">
                          {kindLabel}
                        </span>
                        {detail.issuer && (
                          <span className="rounded-full bg-[#E3F1E9] px-2.5 py-0.5 text-[11px] font-bold text-[#1B4332]">
                            {detail.issuer}
                          </span>
                        )}
                        {detail.kind === "stock" && (
                          <span
                            title={usMarketStatus.detail}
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
                            {usMarketStatus.shortLabel}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-sm text-[#655F56]">{detail.name}</p>
                    </div>
                  </div>

                  <div className="sm:text-right">
                    <p className="font-display font-mono-num text-3xl font-extrabold tracking-tight text-[#181613] sm:text-4xl">
                      {toPrice(displayPriceUsd)}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 sm:justify-end">
                      <ChangeBadge
                        pct={activeDeltaPct}
                        label={hoverPoint ? "vs open" : chartRange.toUpperCase()}
                      />
                      <span className="font-mono-num text-[11px] text-[#655F56]">
                        {hoverPoint
                          ? new Date(hoverPoint.timestamp).toLocaleString(undefined, {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                          : detail.priceChangePct.h24 !== null &&
                            activeDeltaPct !== detail.priceChangePct.h24
                            ? `24h: ${detail.priceChangePct.h24 >= 0 ? "+" : ""}${detail.priceChangePct.h24.toFixed(2)}%`
                            : ""}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Main 12-Col Layout */}
              <div className="grid items-start gap-6 lg:grid-cols-12">
                {/* Left 8 Columns: Chart, Position, Stats, Analysis, Shield, About, News */}
                <div className="space-y-6 lg:col-span-8">
                  <AssetPriceChart
                    points={chart?.points || []}
                    range={chartRange}
                    onRangeChange={setChartRange}
                    loading={loadingChart}
                    currency={currency}
                    fx={fx}
                    onHoverPoint={setHoverPoint}
                  />

                  {/* Your Position Card (when user holds > 0) */}
                  {heldHolding && heldHolding.uiAmount > 0 && (
                    <section className="sapa-card-soft flex flex-col justify-between gap-4 border-[#1B4332]/25 bg-[#E3F1E9]/45 p-5 sm:flex-row sm:items-center">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#1B4332] text-[#FBF9F4]">
                          <Wallet className="h-4 w-4" />
                        </span>
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wide text-[#1B4332]">
                            Your Position in Pocket
                          </p>
                          <p className="font-mono-num text-lg font-extrabold text-[#181613]">
                            {heldHolding.uiAmount.toLocaleString("en-US", {
                              maximumFractionDigits: 5,
                            })}{" "}
                            {detail.symbol}
                            {heldHolding.valueUsd !== null && (
                              <span className="ml-2 text-sm font-bold text-[#655F56]">
                                ({formatFiat(heldHolding.valueUsd * fx, currency)})
                              </span>
                            )}
                          </p>
                        </div>
                      </div>

                      {detail.kind !== "token" && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setTradeModalSide("buy")}
                            className="sapa-btn-primary min-h-[38px] px-4 py-1.5 text-xs"
                          >
                            Buy More
                          </button>
                          <button
                            type="button"
                            onClick={() => setTradeModalSide("sell")}
                            className="inline-flex min-h-[38px] cursor-pointer items-center justify-center rounded-full border border-[#C84B31]/40 bg-[#F7E2E0] px-4 py-1.5 text-xs font-bold text-[#C84B31] transition hover:bg-[#C84B31] hover:text-[#FBF9F4]"
                          >
                            Sell
                          </button>
                        </div>
                      )}
                    </section>
                  )}

                  {/* Compact Horizontal Detail Tabs */}
                  <div className="flex items-center gap-6 overflow-x-auto border-b border-[#E5DEC9] no-scrollbar">
                    {tabs.map((t) => {
                      const active = effectiveTab === t.key;
                      return (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => setActiveTab(t.key)}
                          className={cn(
                            "relative inline-flex shrink-0 cursor-pointer items-center gap-1.5 pb-3 text-sm font-bold transition",
                            active ? "text-[#181613]" : "text-[#655F56] hover:text-[#181613]"
                          )}
                        >
                          <span>{t.label}</span>
                          {t.key === "shield" && detail.shield && (
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-[10px] font-extrabold",
                                detail.shield.verdict === "SAFE" &&
                                "bg-[#E3F1E9] text-[#156141]",
                                detail.shield.verdict === "CAUTION" &&
                                "bg-[#F8ECD6] text-[#9A5B13]",
                                detail.shield.verdict === "AVOID" &&
                                "bg-[#F7E2E0] text-[#A62626]"
                              )}
                            >
                              {detail.shield.verdict}
                            </span>
                          )}
                          {t.key === "news" && detail.assetNews.length > 0 && (
                            <span className="font-mono-num rounded-full bg-[#EAE2D3] px-1.5 py-0.5 text-[10px] font-bold text-[#181613]">
                              {detail.assetNews.length}
                            </span>
                          )}
                          {active && (
                            <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#1B4332]" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* TAB 1: OVERVIEW (Market Stats + Peg Check + About & Links) */}
                  {effectiveTab === "overview" && (
                    <div className="space-y-5">
                      <section className="sapa-card p-5 sm:p-6">
                        <h2 className="font-display text-base font-bold text-[#181613]">
                          Market Stats
                        </h2>
                        <div className="mt-3.5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                          <div className="rounded-2xl bg-[#F4EFE6] p-3.5">
                            <p className="text-[11px] font-semibold text-[#655F56]">Market Cap</p>
                            <p className="font-mono-num mt-1 text-sm font-extrabold text-[#181613]">
                              {detail.marketCapUsd !== null
                                ? formatCompactUsd(detail.marketCapUsd)
                                : "—"}
                            </p>
                          </div>
                          <div className="rounded-2xl bg-[#F4EFE6] p-3.5">
                            <p className="text-[11px] font-semibold text-[#655F56]">FDV</p>
                            <p className="font-mono-num mt-1 text-sm font-extrabold text-[#181613]">
                              {detail.fdvUsd !== null ? formatCompactUsd(detail.fdvUsd) : "—"}
                            </p>
                          </div>
                          <div className="rounded-2xl bg-[#F4EFE6] p-3.5">
                            <p className="text-[11px] font-semibold text-[#655F56]">24h Volume</p>
                            <p className="font-mono-num mt-1 text-sm font-extrabold text-[#181613]">
                              {detail.volume24hUsd !== null
                                ? formatCompactUsd(detail.volume24hUsd)
                                : "—"}
                            </p>
                          </div>
                          <div className="rounded-2xl bg-[#F4EFE6] p-3.5">
                            <p className="text-[11px] font-semibold text-[#655F56]">
                              Solana Liquidity
                            </p>
                            <p className="font-mono-num mt-1 text-sm font-extrabold text-[#181613]">
                              {detail.liquidityUsd !== null
                                ? formatCompactUsd(detail.liquidityUsd)
                                : "—"}
                            </p>
                          </div>
                          <div className="rounded-2xl bg-[#F4EFE6] p-3.5">
                            <p className="text-[11px] font-semibold text-[#655F56]">
                              Holders / Top 10
                            </p>
                            <p className="font-mono-num mt-1 text-sm font-extrabold text-[#181613]">
                              {detail.holdersCount !== null
                                ? detail.holdersCount.toLocaleString("en-US")
                                : "—"}
                              {detail.top10HolderPct !== null && (
                                <span className="ml-1.5 text-xs font-semibold text-[#655F56]">
                                  ({detail.top10HolderPct.toFixed(1)}%)
                                </span>
                              )}
                            </p>
                          </div>
                          <div className="rounded-2xl bg-[#F4EFE6] p-3.5">
                            <p className="text-[11px] font-semibold text-[#655F56]">Pool Age</p>
                            <p className="font-mono-num mt-1 text-sm font-extrabold text-[#181613]">
                              {formatCompactAge(detail.poolCreatedAt)}
                            </p>
                          </div>
                        </div>

                        {detail.athUsd !== null && (
                          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4] px-4 py-2.5 text-xs">
                            <span className="font-semibold text-[#655F56]">All-Time High</span>
                            <div className="flex items-center gap-2">
                              <span className="font-mono-num font-bold text-[#181613]">
                                {toPrice(detail.athUsd)}
                              </span>
                              {detail.athChangePct !== null && (
                                <span className="font-mono-num text-[11px] font-semibold text-[#655F56]">
                                  ({detail.athChangePct.toFixed(1)}%)
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </section>

                      {detail.kind === "stock" && detail.referencePriceUsd !== null && (
                        <StockPegCompareCard
                          symbol={detail.symbol}
                          referenceSymbol={detail.referenceSymbol || detail.symbol}
                          issuer={detail.issuer}
                          onchainPriceUsd={detail.priceUsd}
                          referencePriceUsd={detail.referencePriceUsd}
                          spreadPct={detail.spreadPct}
                          currency={currency}
                          fx={fx}
                        />
                      )}

                      {detail.kind !== "stock" && detail.referencePriceUsd !== null && (
                        <section className="sapa-card-soft space-y-2.5 p-5 lg:hidden">
                          <p className="text-xs font-bold uppercase tracking-wide text-[#655F56]">
                            Real-World Peg Check
                          </p>
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[#655F56]">Solana DEX Price</span>
                            <span className="font-mono-num font-bold text-[#181613]">
                              {toPrice(detail.priceUsd)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[#655F56]">
                              {detail.referenceSymbol || "Reference"} Asset
                            </span>
                            <span className="font-mono-num font-bold text-[#181613]">
                              {toPrice(detail.referencePriceUsd)}
                            </span>
                          </div>
                          {detail.spreadPct !== null && (
                            <div className="flex items-center justify-between border-t border-[#E5DEC9] pt-2 text-xs">
                              <span className="text-[#655F56]">Live Spread</span>
                              <ChangeBadge pct={detail.spreadPct} />
                            </div>
                          )}
                        </section>
                      )}

                      <section className="sapa-card space-y-4 p-5 sm:p-6">
                        <div className="flex items-center gap-2">
                          <Info className="h-4 w-4 text-[#1B4332]" />
                          <h2 className="font-display text-base font-bold text-[#181613]">
                            About {detail.name}
                          </h2>
                        </div>

                        {detail.description ? (
                          <div>
                            <p
                              className={cn(
                                "text-sm leading-relaxed text-[#655F56]",
                                !descExpanded && "line-clamp-4"
                              )}
                            >
                              {detail.description}
                            </p>
                            {detail.description.length > 260 && (
                              <button
                                type="button"
                                onClick={() => setDescExpanded((v) => !v)}
                                className="mt-1.5 cursor-pointer text-xs font-bold text-[#1B4332] hover:underline"
                              >
                                {descExpanded ? "Show less" : "Read full overview"}
                              </button>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-[#655F56]">
                            Solana Mainnet mint verified via CoinGecko onchain telemetry.
                          </p>
                        )}

                        {detail.categories.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {detail.categories.map((cat) => (
                              <span
                                key={cat}
                                className="rounded-full bg-[#EAE2D3]/70 px-2.5 py-0.5 text-[11px] font-semibold text-[#655F56]"
                              >
                                {cat}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap gap-2 border-t border-[#E5DEC9] pt-3">
                          {detail.links.website && (
                            <a
                              href={detail.links.website}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="sapa-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                            >
                              <Globe className="h-3.5 w-3.5" />
                              Website
                            </a>
                          )}
                          {detail.links.twitter && (
                            <a
                              href={detail.links.twitter}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="sapa-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                            >
                              X / Twitter
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                          <a
                            href={detail.links.solscan}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="sapa-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                          >
                            Solscan
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          {detail.links.coingecko && (
                            <a
                              href={detail.links.coingecko}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="sapa-btn-secondary min-h-[34px] px-3 py-1 text-xs"
                            >
                              CoinGecko
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </section>
                    </div>
                  )}

                  {/* TAB 2: SHIELD (Tokens Only) */}
                  {effectiveTab === "shield" && detail.kind === "token" && detail.shield && (
                    <section className="space-y-4">
                      <div
                        className={cn(
                          "sapa-card p-5 sm:p-6",
                          detail.shield.verdict === "SAFE" &&
                          "border-[#156141]/35 bg-[#E3F1E9]/60",
                          detail.shield.verdict === "CAUTION" &&
                          "border-[#9A5B13]/35 bg-[#F8ECD6]/60",
                          detail.shield.verdict === "AVOID" &&
                          "border-[#A62626]/35 bg-[#F7E2E0]/60"
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <ShieldCheck className="h-5 w-5 text-[#1B4332]" />
                            <h2 className="font-display text-lg font-extrabold text-[#181613]">
                              SAPA Shield Guard Report
                            </h2>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={cn(
                                "rounded-full px-3 py-1 text-xs font-extrabold",
                                detail.shield.verdict === "SAFE" &&
                                  "bg-[#156141] text-[#FBF9F4]",
                                detail.shield.verdict === "CAUTION" &&
                                  "bg-[#9A5B13] text-[#FBF9F4]",
                                detail.shield.verdict === "AVOID" &&
                                  "bg-[#A62626] text-[#FBF9F4]"
                              )}
                            >
                              {detail.shield.verdict}
                            </span>
                            <span className="font-mono-num rounded-full bg-[#FBF9F4] px-2.5 py-1 text-xs font-bold text-[#181613]">
                              Score {detail.shield.riskScore}/100
                            </span>
                          </div>
                        </div>
                        <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#FBF9F4]/80">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all",
                              detail.shield.verdict === "SAFE"
                                ? "bg-[#156141]"
                                : detail.shield.verdict === "CAUTION"
                                ? "bg-[#9A5B13]"
                                : "bg-[#A62626]"
                            )}
                            style={{ width: `${Math.max(4, detail.shield.riskScore)}%` }}
                          />
                        </div>
                        <p className="mt-2.5 text-xs leading-relaxed text-[#655F56]">
                          {detail.shield.verdictSummary}
                        </p>
                        {detail.shield.history?.trend === "worsened" && (
                          <div className="mt-3 flex items-start gap-2 rounded-2xl border border-[#A62626]/30 bg-[#F7E2E0] p-3 text-xs text-[#A62626]">
                            <History className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                              <strong>Risk worsened since previous scan:</strong> shifted from{" "}
                              {detail.shield.history.previousVerdict} (
                              {detail.shield.history.previousRiskScore}/100) to{" "}
                              {detail.shield.verdict} ({detail.shield.riskScore}/100).
                            </span>
                          </div>
                        )}

                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                          {detail.shield.checks.map((c) => (
                            <div key={c.key} className="rounded-2xl bg-[#FBF9F4] p-3.5">
                              <div className="flex items-start gap-2">
                                {c.status === "good" && (
                                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#156141]" />
                                )}
                                {c.status === "warn" && (
                                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9A5B13]" />
                                )}
                                {c.status === "bad" && (
                                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#A62626]" />
                                )}
                                {c.status === "unknown" && (
                                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#655F56]" />
                                )}
                                <p className="text-xs font-bold text-[#181613]">{c.label}</p>
                              </div>
                              <p className="font-mono-num mt-1.5 text-xs font-bold text-[#1B4332]">
                                {c.value}
                              </p>
                              <p className="mt-1 text-[11px] leading-relaxed text-[#655F56]">
                                {c.explanation}
                              </p>
                              {c.whyItMatters && (
                                <p className="mt-1.5 border-t border-[#E5DEC9]/70 pt-1.5 text-[10px] leading-relaxed text-[#655F56]">
                                  {c.whyItMatters}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      {detail.shield.topHolders.length > 0 && (
                        <div className="sapa-card-soft p-5">
                          <h3 className="font-display text-base font-bold text-[#181613]">
                            Top Holders
                          </h3>
                          <div className="mt-3 space-y-2.5">
                            {detail.shield.topHolders.slice(0, 5).map((h) => (
                              <div key={`${h.rank}-${h.address}`} className="space-y-1 text-xs">
                                <div className="flex items-center justify-between">
                                  <span className="font-mono-num text-[#655F56]">
                                    #{h.rank} {h.label || shortenAddress(h.address, 5)}
                                  </span>
                                  <span className="font-mono-num font-bold text-[#181613]">
                                    {h.percentage.toFixed(2)}%
                                  </span>
                                </div>
                                <div className="h-1.5 overflow-hidden rounded-full bg-[#EAE2D3]">
                                  <div
                                    className="h-full rounded-full bg-[#1B4332]"
                                    style={{
                                      width: `${Math.min(100, Math.max(2, h.percentage))}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </section>
                  )}

                  {/* TAB 3: ANALYSIS */}
                  {effectiveTab === "analysis" && (
                    <section className="sapa-card space-y-4 p-5 sm:p-6">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
                          <Sparkles className="h-4 w-4" />
                          SAPA Live Analysis
                        </span>
                        {detail.gtScore !== null && (
                          <span className="font-mono-num rounded-full bg-[#EAE2D3] px-2.5 py-0.5 text-[11px] font-bold text-[#181613]">
                            CoinGecko Score {Math.round(detail.gtScore)}/100
                          </span>
                        )}
                      </div>

                      <h2 className="font-display text-lg font-extrabold text-[#181613]">
                        {detail.analysisHeadline}
                      </h2>

                      {(detail.priceChangePct.h24 !== null ||
                        detail.priceChangePct.d7 !== null ||
                        detail.priceChangePct.d30 !== null) && (
                          <div className="flex flex-wrap items-center gap-2">
                            <ChangeBadge pct={detail.priceChangePct.h24} label="24h" />
                            <ChangeBadge pct={detail.priceChangePct.d7} label="7d" />
                            <ChangeBadge pct={detail.priceChangePct.d30} label="30d" />
                          </div>
                        )}

                      <div className="grid gap-3 sm:grid-cols-2">
                        {detail.analysisSignals.map((sig) => (
                          <div
                            key={sig.label}
                            className="rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6]/70 p-3.5"
                          >
                            <div className="flex items-center gap-2">
                              {sig.status === "good" && (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#156141]" />
                              )}
                              {sig.status === "warn" && (
                                <AlertTriangle className="h-4 w-4 shrink-0 text-[#9A5B13]" />
                              )}
                              {sig.status === "bad" && (
                                <ShieldAlert className="h-4 w-4 shrink-0 text-[#A62626]" />
                              )}
                              {sig.status === "neutral" && (
                                <Activity className="h-4 w-4 shrink-0 text-[#1B4332]" />
                              )}
                              <p className="text-xs font-bold text-[#181613]">{sig.label}</p>
                            </div>
                            <p className="mt-1.5 text-xs leading-relaxed text-[#655F56]">
                              {sig.detail}
                            </p>
                          </div>
                        ))}
                      </div>

                      {detail.gtScoreDetails && (
                        <div className="rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4] p-4">
                          <p className="text-xs font-bold text-[#181613]">
                            CoinGecko Onchain Quality Breakdown
                          </p>
                          <div className="mt-3 grid gap-2.5 sm:grid-cols-5">
                            {(
                              [
                                ["Pool", detail.gtScoreDetails.pool],
                                ["Txns", detail.gtScoreDetails.transaction],
                                ["Age", detail.gtScoreDetails.creation],
                                ["Info", detail.gtScoreDetails.info],
                                ["Holders", detail.gtScoreDetails.holders],
                              ] as const
                            ).map(([pillar, val]) => (
                              <div key={pillar} className="space-y-1">
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="font-semibold text-[#655F56]">{pillar}</span>
                                  <span className="font-mono-num font-bold text-[#181613]">
                                    {val !== null ? Math.round(val) : "—"}
                                  </span>
                                </div>
                                <div className="h-1.5 overflow-hidden rounded-full bg-[#EAE2D3]">
                                  <div
                                    className="h-full rounded-full bg-[#1B4332]"
                                    style={{
                                      width: `${val !== null ? Math.min(100, Math.max(4, val)) : 0}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </section>
                  )}

                  {/* TAB 4: NEWS */}
                  {effectiveTab === "news" && (
                    <section className="sapa-card space-y-3 p-5 sm:p-6">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Newspaper className="h-4 w-4 text-[#1B4332]" />
                          <h2 className="font-display text-base font-bold text-[#181613]">
                            {detail.assetNews.length > 0
                              ? `${detail.symbol} News & Headlines`
                              : "Solana & Market Pulse"}
                          </h2>
                        </div>
                        <span className="text-[11px] font-semibold text-[#655F56]">
                          Via CoinGecko News
                        </span>
                      </div>

                      {detail.assetNews.length === 0 && (
                        <p className="text-xs text-[#655F56]">
                          No CoinGecko headlines specifically tag {detail.symbol} right now.
                          Latest broader market headlines:
                        </p>
                      )}

                      <div className="grid gap-3 sm:grid-cols-2">
                        {(detail.assetNews.length > 0
                          ? detail.assetNews
                          : detail.marketPulseNews
                        ).map((art) => (
                          <a
                            key={art.id}
                            href={art.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="sapa-card-soft group flex items-start justify-between gap-3 p-4 transition hover:border-[#1B4332]/40"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[#1B4332]">
                                <span className="rounded-full bg-[#E3F1E9] px-2 py-0.5">
                                  {art.sourceName}
                                </span>
                                <span className="font-mono-num text-[#655F56]">
                                  {formatCompactAge(art.postedAt)}
                                </span>
                              </div>
                              <h3 className="mt-1.5 line-clamp-2 text-xs font-bold leading-snug text-[#181613] group-hover:text-[#1B4332]">
                                {art.title}
                              </h3>
                            </div>
                            <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-[#655F56]" />
                          </a>
                        ))}
                      </div>
                    </section>
                  )}
                </div>

                {/* Right 4 Columns (Desktop Sticky Action Rail) */}
                <div className="hidden space-y-4 lg:sticky lg:top-24 lg:col-span-4 lg:block">
                  {detail.kind === "token" && detail.shield ? (
                    <ShieldGatedSapaSwap
                      key={detail.mint}
                      audit={detail.shield}
                      holdings={walletAddress ? walletHoldings : undefined}
                      onSwapSuccess={() => void refreshWalletData(walletAddress)}
                    />
                  ) : (
                    <>
                      <div className="sapa-card space-y-4 p-5 sm:p-6">
                        <div>
                          <span className="rounded-full bg-[#E3F1E9] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#156141]">
                            Verified {kindLabel}
                          </span>
                          <h2 className="font-display mt-2 text-lg font-extrabold text-[#181613]">
                            Trade {detail.symbol} directly
                          </h2>
                          <p className="mt-1 text-xs leading-relaxed text-[#655F56]">
                            CoinGecko-verified RWA — buy directly with USDC or SOL via Jupiter
                            Mainnet with zero Shield gate.
                          </p>
                        </div>

                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={() => setTradeModalSide("buy")}
                            className="sapa-btn-primary w-full px-5 py-3 text-sm"
                          >
                            <ArrowDownUp className="h-4 w-4" />
                            Buy {detail.symbol}
                          </button>

                          {heldHolding && heldHolding.uiAmount > 0 && (
                            <button
                              type="button"
                              onClick={() => setTradeModalSide("sell")}
                              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-[#C84B31]/35 bg-[#F7E2E0] px-5 py-3 text-sm font-bold text-[#C84B31] transition hover:bg-[#C84B31] hover:text-[#FBF9F4]"
                            >
                              Sell {detail.symbol}
                            </button>
                          )}
                        </div>
                      </div>

                      {detail.referencePriceUsd !== null && (
                        <div className="sapa-card-soft space-y-2.5 p-5">
                          <p className="text-xs font-bold uppercase tracking-wide text-[#655F56]">
                            Real-World Peg Check
                          </p>
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[#655F56]">Solana DEX Price</span>
                            <span className="font-mono-num font-bold text-[#181613]">
                              {toPrice(detail.priceUsd)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[#655F56]">
                              {detail.referenceSymbol || "Reference"} Asset
                            </span>
                            <span className="font-mono-num font-bold text-[#181613]">
                              {toPrice(detail.referencePriceUsd)}
                            </span>
                          </div>
                          {detail.spreadPct !== null && (
                            <div className="flex items-center justify-between border-t border-[#E5DEC9] pt-2 text-xs">
                              <span className="text-[#655F56]">Live Spread</span>
                              <ChangeBadge pct={detail.spreadPct} />
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </>
          )
        )}
      </div>

      {/* Mobile Sticky Quick Trade Bar (RWAs & Tokens) */}
      {detail && (
        <div className="fixed inset-x-0 bottom-20 z-30 mx-auto max-w-md px-4 lg:hidden">
          {detail.kind === "token" && detail.shield ? (
            <div className="flex items-center gap-2 rounded-full border border-[#E5DEC9] bg-[#FBF9F4]/95 p-1.5 shadow-lg backdrop-blur-md">
              <button
                type="button"
                onClick={() => setActiveTab("shield")}
                className={cn(
                  "inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-extrabold",
                  detail.shield.verdict === "SAFE" && "bg-[#E3F1E9] text-[#156141]",
                  detail.shield.verdict === "CAUTION" && "bg-[#F8ECD6] text-[#9A5B13]",
                  detail.shield.verdict === "AVOID" && "bg-[#F7E2E0] text-[#A62626]"
                )}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {detail.shield.verdict}
              </button>
              <button
                type="button"
                onClick={() => setMobileSwapOpen(true)}
                className="sapa-btn-primary min-h-[40px] flex-1 px-4 py-2 text-xs"
              >
                <ArrowDownUp className="h-3.5 w-3.5" />
                SAPA Swap {detail.symbol}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-full border border-[#E5DEC9] bg-[#FBF9F4]/95 p-1.5 shadow-lg backdrop-blur-md">
              <button
                type="button"
                onClick={() => setTradeModalSide("buy")}
                className="sapa-btn-primary min-h-[40px] flex-1 px-4 py-2 text-xs"
              >
                Buy {detail.symbol}
              </button>
              {heldHolding && heldHolding.uiAmount > 0 && (
                <button
                  type="button"
                  onClick={() => setTradeModalSide("sell")}
                  className="inline-flex min-h-[40px] flex-1 cursor-pointer items-center justify-center rounded-full bg-[#C84B31] px-4 py-2 text-xs font-bold text-[#FBF9F4]"
                >
                  Sell {detail.symbol}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Mobile Bottom Sheet Modal for Shield-Gated SAPA Swap */}
      {mobileSwapOpen && detail?.kind === "token" && detail.shield && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#181613]/45 p-0 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileSwapOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-[#F4EFE6] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between px-1">
              <span className="font-display text-sm font-bold text-[#181613]">
                Swap {detail.symbol}
              </span>
              <button
                type="button"
                onClick={() => setMobileSwapOpen(false)}
                aria-label="Close swap sheet"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ShieldGatedSapaSwap
              key={`mobile-${detail.mint}`}
              audit={detail.shield}
              holdings={walletAddress ? walletHoldings : undefined}
              onSwapSuccess={() => {
                setMobileSwapOpen(false);
                void refreshWalletData(walletAddress);
              }}
            />
          </div>
        </div>
      )}

      <AssetTradeModal
        asset={tradeModalSide ? tradeTarget : null}
        initialSide={tradeModalSide || "buy"}
        heldHolding={heldHolding}
        holdings={walletAddress ? walletHoldings : undefined}
        rates={rates}
        onClose={() => setTradeModalSide(null)}
        onSuccess={() => void refreshWalletData(walletAddress)}
      />

      {detail && alertModalOpen && (
        <PriceAlertModal
          key={`${detail.mint}-${currency}`}
          open={alertModalOpen}
          onClose={() => setAlertModalOpen(false)}
          walletAddress={walletAddress}
          mint={detail.mint}
          assetKind={detail.kind}
          symbol={detail.symbol}
          name={detail.name}
          imageUrl={detail.imageUrl}
          currentPriceUsd={detail.priceUsd}
          currency={currency}
          fx={fx}
        />
      )}
    </AppShell>
  );
}
