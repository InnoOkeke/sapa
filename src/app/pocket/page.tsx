"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  AlertCircle,
  ArrowUpRight,
  ExternalLink,
  Eye,
  EyeOff,
  Newspaper,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PortfolioChart } from "@/components/pocket/PortfolioChart";
import { ShareMoneyNoteModal } from "@/components/pocket/ShareMoneyNoteModal";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import { readClientCache, writeClientCache } from "@/lib/client-cache";
import { formatFiat, formatTokenPrice } from "@/lib/currencies";
import type {
  MultiFiatRates,
  NewsArticle,
  SwapReceiptItem,
  WalletSummaryResponse,
} from "@/lib/types";
import { cn, formatCompactAge, shortenAddress } from "@/lib/utils";

type HoldingFilter = "all" | "stock" | "crypto";

export default function PocketPage() {
  const { publicKey, connected } = useWallet();
  const { currency } = useCurrency();

  const [filter, setFilter] = useState<HoldingFilter>("all");
  const [hideBalances, setHideBalances] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [rates, setRates] = useState<MultiFiatRates | null>(() =>
    readClientCache<MultiFiatRates>("rates")
  );
  const [summary, setSummary] = useState<WalletSummaryResponse | null>(null);
  const [swaps, setSwaps] = useState<SwapReceiptItem[]>([]);
  const [verifyingSig, setVerifyingSig] = useState<string | null>(null);
  const [news, setNews] = useState<NewsArticle[]>(
    () => readClientCache<NewsArticle[]>("pocket:news") || []
  );
  const [loading, setLoading] = useState(false);
  const [loadingNews, setLoadingNews] = useState(() => !readClientCache("pocket:news"));
  const [error, setError] = useState<string | null>(null);

  const activeAddress = connected && publicKey ? publicKey.toBase58() : "";

  const loadData = useCallback(async (targetAddress: string) => {
    setLoading(true);
    setError(null);
    try {
      const [ratesRes, walletRes, swapsRes] = await Promise.all([
        fetch("/api/rates", { cache: "no-store" }),
        targetAddress
          ? fetch(`/api/wallet/${encodeURIComponent(targetAddress)}`, { cache: "no-store" })
          : Promise.resolve(null),
        targetAddress
          ? fetch(`/api/swaps?wallet=${encodeURIComponent(targetAddress)}`, { cache: "no-store" })
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      const ratesJson = (await ratesRes.json()) as MultiFiatRates & { error?: string };
      if (!ratesRes.ok) {
        throw new Error(ratesJson.error || "Failed to load CoinGecko FX rates.");
      }
      setRates(ratesJson);
      writeClientCache("rates", ratesJson, 60_000);

      if (walletRes) {
        const walletJson = (await walletRes.json()) as WalletSummaryResponse & { error?: string };
        if (!walletRes.ok) {
          throw new Error(walletJson.error || "Failed to load Solana Mainnet wallet.");
        }
        setSummary(walletJson);
      } else {
        setSummary(null);
      }

      if (swapsRes && swapsRes.ok) {
        const swapsJson = (await swapsRes.json()) as { swaps?: SwapReceiptItem[] };
        setSwaps(swapsJson.swaps || []);
      } else if (!targetAddress) {
        setSwaps([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load pocket data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void loadData(activeAddress);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeAddress, loadData]);

  useEffect(() => {
    if (readClientCache("pocket:news")) return;
    let cancelled = false;
    fetch("/api/news?perPage=6")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { articles?: NewsArticle[] } | null) => {
        if (!cancelled && data?.articles) {
          setNews(data.articles);
          writeClientCache("pocket:news", data.articles, 300_000);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingNews(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleVerifySwap = async (signature: string) => {
    setVerifyingSig(signature);
    try {
      const res = await fetch("/api/swaps", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ signature }),
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        signature?: string;
        status?: "PENDING" | "CONFIRMED" | "FAILED";
      };
      if (json.status) {
        setSwaps((prev) =>
          prev.map((row) =>
            row.signature === signature ? { ...row, status: json.status! } : row
          )
        );
      }
    } finally {
      setVerifyingSig(null);
    }
  };

  const fx = rates?.usdToFiat[currency] ?? 1;
  const toFiat = (usd: number) => formatFiat(usd * fx, currency);

  const filteredHoldings = (summary?.holdings || []).filter((h) => {
    if (filter === "stock") return h.category === "stock";
    if (filter === "crypto") return h.category === "crypto" || h.category === "stable";
    return true;
  });

  return (
    <AppShell
      title="Your Pocket"
      subtitle={`Live Solana Mainnet balances, daily plain-English money note, and market news in ${currency}.`}
    >
      <div className="space-y-6">
        {error && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#A62626]/30 bg-[#F7E2E0] p-4 text-xs text-[#A62626]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-bold">Could not load live wallet data</p>
              <p className="mt-0.5">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => void loadData(activeAddress)}
              className="sapa-btn-secondary px-4 py-1.5 text-xs"
            >
              Retry
            </button>
          </div>
        )}

        {!activeAddress ? (
          <div className="grid gap-5 lg:grid-cols-12">
            <section className="sapa-card p-6 sm:p-8 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="sapa-pill">
                  <Wallet className="h-3.5 w-3.5 text-[#1B4332]" />
                  Mainnet Ready
                </span>
                {rates && (
                  <span className="font-mono-num text-xs font-semibold text-[#655F56]">
                    1 SOL = {toFiat(rates.solUsd)}
                  </span>
                )}
              </div>
              <h2 className="font-display mt-5 text-2xl font-extrabold text-[#181613] sm:text-3xl">
                Connect your Solana wallet
              </h2>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-[#655F56]">
                Tap Connect Wallet above to see your real Mainnet SOL, SPL tokens,
                tokenized stocks, commodities, and daily PnL in {currency}.
              </p>
            </section>

            <section className="sapa-card-soft flex flex-col justify-between gap-4 p-6 lg:col-span-5">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-[#1B4332]">
                  Quick Shortcuts
                </p>
                <p className="mt-1 text-sm text-[#655F56]">
                  Explore live Solana tokens, US stocks &amp; commodities, create a local
                  fiat invoice, or check a new SPL token.
                </p>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
                <Link href="/markets" className="sapa-btn-primary px-4 py-2.5 text-xs">
                  <TrendingUp className="h-3.5 w-3.5" />
                  Explore Markets
                </Link>
                <Link href="/pay" className="sapa-btn-secondary px-4 py-2.5 text-xs">
                  <Send className="h-3.5 w-3.5 text-[#1B4332]" />
                  Create Local-Fiat Invoice
                </Link>
              </div>
            </section>
          </div>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-12">
            {/* Left Column: Net Worth + Holdings */}
            <div className="space-y-5 lg:col-span-7">
              <section className="sapa-card p-6 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="sapa-pill">
                    <Wallet className="h-3.5 w-3.5 text-[#1B4332]" />
                    {shortenAddress(activeAddress, 5)}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setHideBalances((v) => !v)}
                      aria-label="Toggle balance visibility"
                      title={hideBalances ? "Show balances" : "Hide balances"}
                      className="sapa-btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
                    >
                      {hideBalances ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                      {hideBalances ? "Hidden" : "Hide"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadData(activeAddress)}
                      disabled={loading}
                      className="sapa-btn-secondary min-h-[36px] px-3.5 py-1.5 text-xs disabled:opacity-60"
                    >
                      <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
                      Refresh
                    </button>
                  </div>
                </div>

                <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-[#655F56]">
                  Total Pocket Value ({currency})
                </p>

                {loading && !summary ? (
                  <div className="mt-2 h-11 w-48 animate-pulse rounded-xl bg-[#EAE2D3]" />
                ) : (
                  <p className="font-display font-mono-num mt-1 text-4xl font-extrabold tracking-tight text-[#181613] sm:text-5xl">
                    {hideBalances
                      ? "••••••"
                      : summary
                      ? toFiat(summary.totalUsd)
                      : formatFiat(0, currency)}
                  </p>
                )}

                {summary && (
                  <>
                    <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div className="rounded-2xl bg-[#EAE2D3]/65 p-3.5">
                        <p className="text-[11px] font-semibold text-[#655F56]">
                          Stocks &amp; RWAs
                        </p>
                        <p className="font-mono-num mt-0.5 text-base font-bold text-[#181613]">
                          {hideBalances ? "••••" : toFiat(summary.stocksUsd)}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#EAE2D3]/65 p-3.5">
                        <p className="text-[11px] font-semibold text-[#655F56]">Cash (Stables)</p>
                        <p className="font-mono-num mt-0.5 text-base font-bold text-[#181613]">
                          {hideBalances ? "••••" : toFiat(summary.stableUsd)}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#EAE2D3]/65 p-3.5">
                        <p className="text-[11px] font-semibold text-[#655F56]">Crypto</p>
                        <p className="font-mono-num mt-0.5 text-base font-bold text-[#181613]">
                          {hideBalances ? "••••" : toFiat(summary.cryptoUsd)}
                        </p>
                      </div>
                    </div>

                    <PortfolioChart
                      walletAddress={summary.walletAddress}
                      currentTotalUsd={summary.totalUsd}
                      currentStocksUsd={summary.stocksUsd}
                      currentCryptoUsd={summary.cryptoUsd}
                      currentStableUsd={summary.stableUsd}
                      updatedAt={summary.updatedAt}
                      currency={currency}
                      fx={fx}
                      hideBalances={hideBalances}
                    />
                  </>
                )}
              </section>

              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-[#181613]">Holdings</h2>
                  <div className="inline-flex rounded-full border border-[#E5DEC9] bg-[#FBF9F4] p-1 text-xs font-semibold">
                    {(
                      [
                        ["all", "All"],
                        ["stock", "Stocks & RWAs"],
                        ["crypto", "Crypto"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFilter(key)}
                        className={cn(
                          "cursor-pointer rounded-full px-3.5 py-1.5 transition",
                          filter === key
                            ? "bg-[#1B4332] text-[#FBF9F4]"
                            : "text-[#655F56] hover:text-[#181613]"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {loading && !summary ? (
                  <div className="sapa-card-soft h-24 animate-pulse" />
                ) : filteredHoldings.length === 0 ? (
                  <div className="sapa-card-soft p-6 text-center">
                    <p className="text-sm font-semibold text-[#181613]">
                      No {filter === "stock" ? "stocks or commodities" : "holdings"} found
                    </p>
                    <p className="mt-1 text-xs text-[#655F56]">
                      {filter === "stock"
                        ? "Browse live Solana US stocks, ETFs, and commodities in Markets."
                        : "This wallet has zero non-zero Mainnet balances in this category."}
                    </p>
                    {filter === "stock" && (
                      <Link
                        href="/markets?tab=stocks"
                        className="sapa-btn-primary mt-4 px-5 py-2.5 text-xs"
                      >
                        <TrendingUp className="h-3.5 w-3.5" />
                        Browse Stocks &amp; RWAs
                      </Link>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredHoldings.map((h) => (
                      <div
                        key={h.mint}
                        className="sapa-card-soft flex items-center justify-between gap-3 p-4 transition hover:border-[#1B4332]/35"
                      >
                        <Link
                          href={`/markets/${encodeURIComponent(h.mint)}?kind=${
                            h.category === "stock" ? "stock" : "token"
                          }`}
                          className="flex min-w-0 flex-1 items-center gap-3"
                        >
                          {h.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={h.imageUrl}
                              alt={h.symbol}
                              className="h-10 w-10 shrink-0 rounded-full border border-[#E5DEC9] object-cover"
                            />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-xs font-bold text-[#181613]">
                              {h.symbol.slice(0, 3)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate font-bold text-sm text-[#181613]">
                                {h.symbol}
                              </p>
                              {h.category === "stock" && (
                                <span className="rounded-full bg-[#E3F1E9] px-2 py-0.5 text-[10px] font-bold text-[#1B4332]">
                                  RWA
                                </span>
                              )}
                            </div>
                            <p className="font-mono-num truncate text-xs text-[#655F56]">
                              {h.uiAmount.toLocaleString("en-US", {
                                maximumFractionDigits: 5,
                              })}{" "}
                              {h.symbol}
                            </p>
                            {h.pnl && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                {h.pnl.avgBuyPriceUsd !== null && !hideBalances && (
                                  <span className="font-mono-num rounded-full bg-[#EAE2D3]/75 px-2 py-0.5 text-[10px] font-semibold text-[#655F56]">
                                    Avg {formatTokenPrice(h.pnl.avgBuyPriceUsd * fx, currency)}
                                  </span>
                                )}
                                {h.pnl.unrealizedUsd !== null && (
                                  <span
                                    className={cn(
                                      "font-mono-num rounded-full px-2 py-0.5 text-[10px] font-bold",
                                      h.pnl.unrealizedUsd >= 0
                                        ? "bg-[#E3F1E9] text-[#156141]"
                                        : "bg-[#F7E2E0] text-[#A62626]"
                                    )}
                                  >
                                    {hideBalances
                                      ? h.pnl.unrealizedPct !== null
                                        ? `Unrealized ${h.pnl.unrealizedPct >= 0 ? "+" : ""}${h.pnl.unrealizedPct.toFixed(1)}%`
                                        : "Unrealized ••••"
                                      : `${h.pnl.unrealizedUsd >= 0 ? "+" : ""}${toFiat(h.pnl.unrealizedUsd)}${
                                          h.pnl.unrealizedPct !== null
                                            ? ` (${h.pnl.unrealizedPct >= 0 ? "+" : ""}${h.pnl.unrealizedPct.toFixed(1)}%)`
                                            : ""
                                        }`}
                                  </span>
                                )}
                                {h.pnl.realizedUsd !== null &&
                                  Math.abs(h.pnl.realizedUsd) >= 0.01 && (
                                    <span
                                      className={cn(
                                        "font-mono-num rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                        h.pnl.realizedUsd >= 0
                                          ? "bg-[#E3F1E9]/70 text-[#156141]"
                                          : "bg-[#F7E2E0]/70 text-[#A62626]"
                                      )}
                                    >
                                      Realized{" "}
                                      {hideBalances
                                        ? "••••"
                                        : `${h.pnl.realizedUsd >= 0 ? "+" : ""}${toFiat(h.pnl.realizedUsd)}`}
                                    </span>
                                  )}
                              </div>
                            )}
                          </div>
                        </Link>

                        <div className="flex shrink-0 items-center gap-2.5 text-right">
                          <Link
                            href={`/markets/${encodeURIComponent(h.mint)}?kind=${
                              h.category === "stock" ? "stock" : "token"
                            }`}
                          >
                            <p className="font-mono-num text-sm font-bold text-[#181613]">
                              {hideBalances
                                ? "••••"
                                : h.valueUsd !== null
                                ? toFiat(h.valueUsd)
                                : "Unpriced"}
                            </p>
                            {h.change24hPct !== null && (
                              <p
                                className={cn(
                                  "font-mono-num text-[11px] font-semibold",
                                  h.change24hPct >= 0 ? "text-[#156141]" : "text-[#A62626]"
                                )}
                              >
                                {h.change24hPct >= 0 ? "+" : ""}
                                {h.change24hPct.toFixed(2)}%
                              </p>
                            )}
                          </Link>
                          <Link
                            href={
                              h.category === "stock"
                                ? `/markets/${encodeURIComponent(h.mint)}?kind=stock`
                                : `/guard?mint=${encodeURIComponent(h.mint)}`
                            }
                            title={
                              h.category === "stock"
                                ? "View asset & trade"
                                : "Run SAPA Shield check"
                            }
                            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E5DEC9] bg-[#F4EFE6] text-[#1B4332] transition hover:border-[#1B4332]/40 hover:bg-[#E3F1E9]"
                          >
                            {h.category === "stock" ? (
                              <TrendingUp className="h-4 w-4" />
                            ) : (
                              <ShieldCheck className="h-4 w-4" />
                            )}
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Right Column: Daily Note + Recent Trades + Actions */}
            <div className="space-y-5 lg:col-span-5">
              {summary && (
                <section className="sapa-card p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
                      <Sparkles className="h-4 w-4" />
                      Daily Money Note
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num rounded-full bg-[#EAE2D3] px-2.5 py-0.5 text-[11px] font-semibold text-[#181613]">
                        {summary.dailyDigest.tradesLast24h} swaps / 24h
                      </span>
                      <button
                        type="button"
                        onClick={() => setShareOpen(true)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] px-2.5 py-1 text-[11px] font-bold text-[#1B4332] transition hover:border-[#1B4332]/40 hover:bg-[#E3F1E9]"
                      >
                        <Share2 className="h-3 w-3" />
                        Share
                      </button>
                    </div>
                  </div>
                  <h2 className="font-display mt-3 text-lg font-bold text-[#181613]">
                    {summary.dailyDigest.headline}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#655F56]">
                    {summary.dailyDigest.details}
                  </p>

                  {summary.dailyDigest.topMoverSymbol &&
                    summary.dailyDigest.topMoverChange24hPct !== null && (
                      <div className="mt-3">
                        <span
                          className={cn(
                            "font-mono-num inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
                            summary.dailyDigest.topMoverChange24hPct >= 0
                              ? "bg-[#E3F1E9] text-[#156141]"
                              : "bg-[#F7E2E0] text-[#A62626]"
                          )}
                        >
                          Top Mover: {summary.dailyDigest.topMoverSymbol}{" "}
                          {summary.dailyDigest.topMoverChange24hPct >= 0 ? "+" : ""}
                          {summary.dailyDigest.topMoverChange24hPct.toFixed(2)}%
                        </span>
                      </div>
                    )}

                  <div className="mt-5 grid grid-cols-3 gap-3 border-t border-[#E5DEC9] pt-4">
                    <div>
                      <p className="text-[11px] font-medium text-[#655F56]">24h Move</p>
                      <p
                        className={cn(
                          "font-mono-num text-sm font-bold",
                          summary.dailyDigest.change24hUsd >= 0
                            ? "text-[#156141]"
                            : "text-[#A62626]"
                        )}
                      >
                        {hideBalances
                          ? "••••"
                          : `${summary.dailyDigest.change24hUsd >= 0 ? "+" : ""}${toFiat(
                              summary.dailyDigest.change24hUsd
                            )}`}
                      </p>
                      {summary.dailyDigest.change24hPct !== null && (
                        <p
                          className={cn(
                            "font-mono-num text-[11px] font-semibold",
                            summary.dailyDigest.change24hPct >= 0
                              ? "text-[#156141]"
                              : "text-[#A62626]"
                          )}
                        >
                          {summary.dailyDigest.change24hPct >= 0 ? "+" : ""}
                          {summary.dailyDigest.change24hPct.toFixed(2)}%
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-[#655F56]">Realized PnL</p>
                      <p
                        className={cn(
                          "font-mono-num text-sm font-bold",
                          summary.pnl.realizedUsd >= 0 ? "text-[#156141]" : "text-[#A62626]"
                        )}
                      >
                        {hideBalances
                          ? "••••"
                          : `${summary.pnl.realizedUsd >= 0 ? "+" : ""}${toFiat(
                              summary.pnl.realizedUsd
                            )}`}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-[#655F56]">Unrealized PnL</p>
                      <p
                        className={cn(
                          "font-mono-num text-sm font-bold",
                          summary.pnl.unrealizedUsd >= 0 ? "text-[#156141]" : "text-[#A62626]"
                        )}
                      >
                        {hideBalances
                          ? "••••"
                          : `${summary.pnl.unrealizedUsd >= 0 ? "+" : ""}${toFiat(
                              summary.pnl.unrealizedUsd
                            )}`}
                      </p>
                    </div>
                  </div>
                </section>
              )}

              {swaps.length > 0 && (
                <section className="sapa-card-soft space-y-3 p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-[#181613]">
                      SAPA Swap Receipts
                    </h2>
                    <span className="font-mono-num rounded-full bg-[#EAE2D3] px-2.5 py-0.5 text-[11px] font-semibold text-[#181613]">
                      {swaps.length} saved
                    </span>
                  </div>
                  <div className="space-y-2">
                    {swaps.slice(0, 6).map((s) => (
                      <div
                        key={s.signature}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6]/70 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-mono-num truncate font-semibold text-[#181613]">
                              {s.inputAmount.toLocaleString("en-US", {
                                maximumFractionDigits: 4,
                              })}{" "}
                              {s.inputSymbol} →{" "}
                              {s.outputAmount.toLocaleString("en-US", {
                                maximumFractionDigits: 4,
                              })}{" "}
                              {s.outputSymbol}
                            </p>
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                                s.status === "CONFIRMED"
                                  ? "bg-[#E3F1E9] text-[#156141]"
                                  : s.status === "FAILED"
                                  ? "bg-[#F7E2E0] text-[#A62626]"
                                  : "bg-[#F8ECD6] text-[#9A5B13]"
                              )}
                            >
                              {s.status === "CONFIRMED"
                                ? "Confirmed"
                                : s.status === "FAILED"
                                ? "Failed"
                                : "Pending"}
                            </span>
                          </div>
                          <p className="font-mono-num mt-0.5 text-[11px] text-[#655F56]">
                            {new Date(s.createdAt).toLocaleDateString()} · Slippage{" "}
                            {(s.slippageBps / 100).toFixed(1)}%
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {s.status === "PENDING" && (
                            <button
                              type="button"
                              onClick={() => void handleVerifySwap(s.signature)}
                              disabled={verifyingSig === s.signature}
                              className="cursor-pointer rounded-full border border-[#E5DEC9] bg-[#FBF9F4] px-2.5 py-1 text-[11px] font-bold text-[#1B4332] hover:border-[#1B4332] disabled:opacity-50"
                            >
                              {verifyingSig === s.signature ? "..." : "Verify"}
                            </button>
                          )}
                          <a
                            href={`https://solscan.io/tx/${s.signature}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="View swap receipt on Solscan"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56] hover:text-[#1B4332]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {summary && summary.recentTrades.length > 0 && (
                <section className="sapa-card-soft space-y-3 p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-[#181613]">
                      Recent Onchain Trades
                    </h2>
                    <Link
                      href="/markets"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B4332] hover:underline"
                    >
                      Markets
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                  <div className="space-y-2">
                    {summary.recentTrades.slice(0, 5).map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6]/70 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#181613]">
                            {t.fromTokenSymbol || t.fromTokenAddress.slice(0, 4)} →{" "}
                            {t.toTokenSymbol || t.toTokenAddress.slice(0, 4)}
                          </p>
                          <p className="text-[11px] text-[#655F56]">
                            {new Date(t.timestamp).toLocaleDateString()}
                          </p>
                        </div>
                        <span className="font-mono-num shrink-0 font-bold text-[#181613]">
                          {toFiat(t.volumeUsd)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="grid grid-cols-3 gap-2">
                <Link href="/pay" className="sapa-btn-primary px-3 py-2.5 text-xs">
                  <Send className="h-3.5 w-3.5" />
                  Invoice
                </Link>
                <Link href="/markets" className="sapa-btn-secondary px-3 py-2.5 text-xs">
                  <TrendingUp className="h-3.5 w-3.5 text-[#1B4332]" />
                  Markets
                </Link>
                <Link
                  href="/guard?mode=wallet"
                  className="sapa-btn-secondary px-3 py-2.5 text-xs"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#1B4332]" />
                  Scan Risks
                </Link>
              </section>
            </div>
          </div>
        )}

        {/* Live CoinGecko Market News */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Newspaper className="h-4 w-4 text-[#1B4332]" />
              <h2 className="font-display text-lg font-bold text-[#181613]">
                Live Market News
              </h2>
            </div>
            <span className="text-[11px] font-semibold text-[#655F56]">
              Via CoinGecko News
            </span>
          </div>

          {loadingNews ? (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="sapa-card-soft h-24 animate-pulse" />
              <div className="sapa-card-soft h-24 animate-pulse" />
            </div>
          ) : news.length === 0 ? (
            <div className="sapa-card-soft p-5 text-xs text-[#655F56]">
              Market headlines are temporarily unavailable.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {news.map((item) => (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sapa-card-soft group flex items-start justify-between gap-3 p-4 transition hover:border-[#1B4332]/40"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    {item.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.imageUrl}
                        alt=""
                        className="h-14 w-14 shrink-0 rounded-xl border border-[#E5DEC9] object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[#1B4332]">
                        <span className="rounded-full bg-[#E3F1E9] px-2 py-0.5">
                          {item.sourceName}
                        </span>
                        <span className="font-mono-num text-[#655F56]">
                          {formatCompactAge(item.postedAt)} ago
                        </span>
                      </div>
                      <h3 className="mt-1.5 line-clamp-2 text-sm font-bold leading-snug text-[#181613] group-hover:text-[#1B4332]">
                        {item.title}
                      </h3>
                    </div>
                  </div>
                  <ExternalLink className="mt-1 h-4 w-4 shrink-0 text-[#655F56] transition group-hover:text-[#1B4332]" />
                </a>
              ))}
            </div>
          )}
        </section>
      </div>

      {summary && (
        <ShareMoneyNoteModal
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          summary={summary}
          currency={currency}
          fx={fx}
        />
      )}
    </AppShell>
  );
}
