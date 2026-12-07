"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  AlertCircle,
  ArrowUpRight,
  ReceiptText,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import { formatFiat } from "@/lib/currencies";
import type { MultiFiatRates, WalletSummaryResponse } from "@/lib/types";
import { cn, shortenAddress } from "@/lib/utils";

type HoldingFilter = "all" | "stock" | "crypto";

export default function PocketPage() {
  const { publicKey, connected } = useWallet();
  const { currency } = useCurrency();

  const [inspectedAddress, setInspectedAddress] = useState("");
  const [addressDraft, setAddressDraft] = useState("");
  const [filter, setFilter] = useState<HoldingFilter>("all");

  const [rates, setRates] = useState<MultiFiatRates | null>(null);
  const [summary, setSummary] = useState<WalletSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeAddress =
    inspectedAddress.trim() || (connected && publicKey ? publicKey.toBase58() : "");

  const loadData = useCallback(async (targetAddress: string) => {
    setLoading(true);
    setError(null);
    try {
      const [ratesRes, walletRes] = await Promise.all([
        fetch("/api/rates", { cache: "no-store" }),
        targetAddress
          ? fetch(`/api/wallet/${encodeURIComponent(targetAddress)}`, { cache: "no-store" })
          : Promise.resolve(null),
      ]);

      const ratesJson = (await ratesRes.json()) as MultiFiatRates & { error?: string };
      if (!ratesRes.ok) {
        throw new Error(ratesJson.error || "Failed to load CoinGecko FX rates.");
      }
      setRates(ratesJson);

      if (walletRes) {
        const walletJson = (await walletRes.json()) as WalletSummaryResponse & { error?: string };
        if (!walletRes.ok) {
          throw new Error(walletJson.error || "Failed to load Solana Mainnet wallet.");
        }
        setSummary(walletJson);
      } else {
        setSummary(null);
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

  const fx = rates?.usdToFiat[currency] ?? 1;
  const toFiat = (usd: number) => formatFiat(usd * fx, currency);

  const filteredHoldings = (summary?.holdings || []).filter((h) => {
    if (filter === "stock") return h.category === "stock";
    if (filter === "crypto") return h.category === "crypto" || h.category === "stable";
    return true;
  });

  const handleInspectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setInspectedAddress(addressDraft.trim());
  };

  return (
    <AppShell
      title="Your Pocket"
      subtitle={`Live Solana Mainnet balances, tokenized stocks, and weekly plain-English digest in ${currency}.`}
    >
      <div className="space-y-5">
        {/* Read-only wallet lookup bar */}
        <form
          onSubmit={handleInspectSubmit}
          className="sapa-card-soft flex flex-col gap-2 p-2.5 sm:flex-row sm:items-center"
        >
          <div className="flex flex-1 items-center gap-2 px-2">
            <Search className="h-4 w-4 shrink-0 text-[#655F56]" />
            <input
              type="text"
              value={addressDraft}
              onChange={(e) => setAddressDraft(e.target.value)}
              placeholder="Paste any Solana wallet address to inspect live..."
              className="font-mono-num min-w-0 flex-1 bg-transparent py-2 text-xs text-[#181613] placeholder:text-[#655F56]/70 outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            {inspectedAddress && (
              <button
                type="button"
                onClick={() => {
                  setInspectedAddress("");
                  setAddressDraft("");
                }}
                className="sapa-btn-secondary px-4 py-2 text-xs"
              >
                Reset
              </button>
            )}
            <button type="submit" className="sapa-btn-primary w-full px-5 py-2 text-xs sm:w-auto">
              Inspect Wallet
            </button>
          </div>
        </form>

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
                Tap Connect above to view your real Mainnet SOL, SPL, Token-2022 stocks,
                and weekly PnL in {currency} — or paste any public Solana wallet address
                above to inspect it live.
              </p>
            </section>

            <section className="sapa-card-soft flex flex-col justify-between gap-4 p-6 lg:col-span-5">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-[#1B4332]">
                  Quick Shortcuts
                </p>
                <p className="mt-1 text-sm text-[#655F56]">
                  Jump straight into invoicing, token safety checks, or live Solana
                  tokenized stocks while browsing.
                </p>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
                <Link href="/pay" className="sapa-btn-primary px-4 py-2.5 text-xs">
                  <Send className="h-3.5 w-3.5" />
                  Create Local-Fiat Invoice
                </Link>
                <Link href="/guard?tab=stocks" className="sapa-btn-secondary px-4 py-2.5 text-xs">
                  <TrendingUp className="h-3.5 w-3.5 text-[#1B4332]" />
                  Browse Live Solana Stocks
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
                    {inspectedAddress ? " (Read-only)" : ""}
                  </span>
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

                <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-[#655F56]">
                  Total Pocket Value ({currency})
                </p>

                {loading && !summary ? (
                  <div className="mt-2 h-11 w-48 animate-pulse rounded-xl bg-[#EAE2D3]" />
                ) : (
                  <p className="font-display font-mono-num mt-1 text-4xl font-extrabold tracking-tight text-[#181613] sm:text-5xl">
                    {summary ? toFiat(summary.totalUsd) : formatFiat(0, currency)}
                  </p>
                )}

                {summary && (
                  <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="rounded-2xl bg-[#EAE2D3]/65 p-3.5">
                      <p className="text-[11px] font-semibold text-[#655F56]">
                        Stocks &amp; RWAs
                      </p>
                      <p className="font-mono-num mt-0.5 text-base font-bold text-[#181613]">
                        {toFiat(summary.stocksUsd)}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#EAE2D3]/65 p-3.5">
                      <p className="text-[11px] font-semibold text-[#655F56]">Cash (Stables)</p>
                      <p className="font-mono-num mt-0.5 text-base font-bold text-[#181613]">
                        {toFiat(summary.stableUsd)}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#EAE2D3]/65 p-3.5">
                      <p className="text-[11px] font-semibold text-[#655F56]">Crypto</p>
                      <p className="font-mono-num mt-0.5 text-base font-bold text-[#181613]">
                        {toFiat(summary.cryptoUsd)}
                      </p>
                    </div>
                  </div>
                )}
              </section>

              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-[#181613]">Holdings</h2>
                  <div className="inline-flex rounded-full border border-[#E5DEC9] bg-[#FBF9F4] p-1 text-xs font-semibold">
                    {(
                      [
                        ["all", "All"],
                        ["stock", "Stocks"],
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
                      No {filter === "stock" ? "tokenized stocks" : "holdings"} found
                    </p>
                    <p className="mt-1 text-xs text-[#655F56]">
                      {filter === "stock"
                        ? "Browse live Solana tokenized stocks in Guard & Grow to park earnings."
                        : "This wallet has zero non-zero Mainnet balances in this category."}
                    </p>
                    {filter === "stock" && (
                      <Link
                        href="/guard?tab=stocks"
                        className="sapa-btn-primary mt-4 px-5 py-2.5 text-xs"
                      >
                        <TrendingUp className="h-3.5 w-3.5" />
                        Browse Live Solana Stocks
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
                        <div className="flex min-w-0 items-center gap-3">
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
                              <p className="truncate font-bold text-sm text-[#181613]">{h.symbol}</p>
                              {h.category === "stock" && (
                                <span className="rounded-full bg-[#E3F1E9] px-2 py-0.5 text-[10px] font-bold text-[#1B4332]">
                                  Stock
                                </span>
                              )}
                            </div>
                            <p className="font-mono-num truncate text-xs text-[#655F56]">
                              {h.uiAmount.toLocaleString("en-US", { maximumFractionDigits: 5 })}{" "}
                              {h.symbol}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2.5 text-right">
                          <div>
                            <p className="font-mono-num text-sm font-bold text-[#181613]">
                              {h.valueUsd !== null ? toFiat(h.valueUsd) : "Unpriced"}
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
                          </div>
                          <Link
                            href={`/guard?mint=${encodeURIComponent(h.mint)}`}
                            title="Run SAPA Shield check"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E5DEC9] bg-[#F4EFE6] text-[#1B4332] transition hover:border-[#1B4332]/40 hover:bg-[#E3F1E9]"
                          >
                            <ShieldCheck className="h-4 w-4" />
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Right Column: Weekly Note + Recent Trades + Actions */}
            <div className="space-y-5 lg:col-span-5">
              {summary && (
                <section className="sapa-card p-6">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
                      <Sparkles className="h-4 w-4" />
                      Weekly Money Note
                    </span>
                    <span className="font-mono-num rounded-full bg-[#EAE2D3] px-2.5 py-0.5 text-[11px] font-semibold text-[#181613]">
                      {summary.weeklyDigest.tradesLast7d} swaps / 7d
                    </span>
                  </div>
                  <h2 className="font-display mt-3 text-lg font-bold text-[#181613]">
                    {summary.weeklyDigest.headline}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#655F56]">
                    {summary.weeklyDigest.details}
                  </p>

                  <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#E5DEC9] pt-4">
                    <div>
                      <p className="text-[11px] font-medium text-[#655F56]">Realized PnL</p>
                      <p
                        className={cn(
                          "font-mono-num text-sm font-bold",
                          summary.pnl.realizedUsd >= 0 ? "text-[#156141]" : "text-[#A62626]"
                        )}
                      >
                        {summary.pnl.realizedUsd >= 0 ? "+" : ""}
                        {toFiat(summary.pnl.realizedUsd)}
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
                        {summary.pnl.unrealizedUsd >= 0 ? "+" : ""}
                        {toFiat(summary.pnl.unrealizedUsd)}
                      </p>
                    </div>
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
                      href="/tax"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B4332] hover:underline"
                    >
                      Tax &amp; Receipts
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

              <section className="grid grid-cols-2 gap-2.5">
                <Link href="/pay" className="sapa-btn-primary px-4 py-2.5 text-xs">
                  <Send className="h-3.5 w-3.5" />
                  Create Invoice
                </Link>
                <Link href="/tax" className="sapa-btn-secondary px-4 py-2.5 text-xs">
                  <ReceiptText className="h-3.5 w-3.5 text-[#1B4332]" />
                  Export Tax
                </Link>
              </section>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
