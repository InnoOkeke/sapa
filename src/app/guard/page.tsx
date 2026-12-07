"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import { signAndSendBase64Transaction } from "@/lib/client-solana";
import { formatFiat } from "@/lib/currencies";
import type { MultiFiatRates, TokenShieldReport, TokenizedStockItem } from "@/lib/types";
import { cn, shortenAddress } from "@/lib/utils";

const WSOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

interface SearchPoolResult {
  mint: string;
  symbol: string;
  name: string;
  poolName: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
}

interface SwapQuotePayload {
  quote: {
    inAmount: string;
    outAmount: string;
    priceImpactPct: string;
    routePlan?: Array<{ swapInfo?: { label?: string } }>;
  };
  liquidity: {
    warning: string | null;
    isLowLiquidity: boolean;
  };
}

function InlineJupiterSwap({
  targetMint,
  targetSymbol,
  targetDecimals,
}: {
  targetMint: string;
  targetSymbol: string;
  targetDecimals: number;
}) {
  const { connection } = useConnection();
  const { publicKey, connected, sendTransaction } = useWallet();

  const [payMint, setPayMint] = useState<string>(USDC_MINT);
  const [amount, setAmount] = useState("10");
  const [quote, setQuote] = useState<SwapQuotePayload | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const [swapSig, setSwapSig] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const payDecimals = payMint === WSOL_MINT ? 9 : 6;
  const paySymbol = payMint === WSOL_MINT ? "SOL" : "USDC";

  const fetchQuote = useCallback(async () => {
    const val = Number(amount);
    if (!Number.isFinite(val) || val <= 0) {
      setQuote(null);
      return;
    }
    setQuoting(true);
    setError(null);
    try {
      const amountRaw = String(Math.round(val * 10 ** payDecimals));
      const res = await fetch("/api/swap/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          inputMint: payMint,
          outputMint: targetMint,
          amountRaw,
          swapMode: "ExactIn",
          slippageBps: 100,
        }),
      });
      const json = (await res.json()) as SwapQuotePayload & { error?: string };
      if (!res.ok) throw new Error(json.error || "Quote failed.");
      setQuote(json);
    } catch (err) {
      setQuote(null);
      setError(err instanceof Error ? err.message : "Could not quote swap.");
    } finally {
      setQuoting(false);
    }
  }, [amount, payDecimals, payMint, targetMint]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchQuote();
    }, 350);
    return () => clearTimeout(timer);
  }, [fetchQuote]);

  const handleSwap = async () => {
    if (!connected || !publicKey || !quote) return;
    setSwapping(true);
    setError(null);
    setSwapSig(null);
    try {
      const buildRes = await fetch("/api/swap/build", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "jupiter_swap",
          userPublicKey: publicKey.toBase58(),
          quoteResponse: quote.quote,
        }),
      });
      const buildJson = (await buildRes.json()) as {
        transactionBase64?: string;
        lastValidBlockHeight?: number;
        error?: string;
      };
      if (!buildRes.ok || !buildJson.transactionBase64) {
        throw new Error(buildJson.error || "Could not build Jupiter swap.");
      }

      const sig = await signAndSendBase64Transaction({
        transactionBase64: buildJson.transactionBase64,
        connection,
        sendTransaction,
        lastValidBlockHeight: buildJson.lastValidBlockHeight,
      });
      setSwapSig(sig);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Swap failed.");
    } finally {
      setSwapping(false);
    }
  };

  const outHuman = quote
    ? Number(quote.quote.outAmount) / 10 ** targetDecimals
    : null;

  return (
    <div className="mt-4 space-y-3 rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6] p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold text-[#181613]">
          Swap into {targetSymbol} (Mainnet)
        </p>
        <div className="inline-flex rounded-full bg-[#EAE2D3] p-0.5 text-[11px] font-bold">
          {[
            [USDC_MINT, "USDC"],
            [WSOL_MINT, "SOL"],
          ].map(([mint, label]) => (
            <button
              key={mint}
              type="button"
              onClick={() => {
                setPayMint(mint);
                setAmount(mint === WSOL_MINT ? "0.25" : "10");
              }}
              className={cn(
                "cursor-pointer rounded-full px-3 py-1 transition",
                payMint === mint
                  ? "bg-[#1B4332] text-[#FBF9F4]"
                  : "text-[#655F56]"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="number"
          step="any"
          min="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="sapa-input font-mono-num w-full bg-[#FBF9F4] px-3.5 py-2 text-sm font-bold"
        />
        <span className="text-xs font-bold text-[#655F56]">{paySymbol}</span>
      </div>

      {quoting && (
        <div className="flex items-center gap-1.5 text-xs text-[#655F56]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1B4332]" />
          Fetching live Jupiter route...
        </div>
      )}

      {outHuman !== null && quote && (
        <div className="space-y-1 text-xs">
          <div className="flex justify-between">
            <span className="text-[#655F56]">Estimated received</span>
            <span className="font-mono-num font-bold text-[#1B4332]">
              {outHuman.toLocaleString("en-US", { maximumFractionDigits: 6 })} {targetSymbol}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#655F56]">Price impact</span>
            <span className="font-mono-num text-[#181613]">
              {Number(quote.quote.priceImpactPct || 0).toFixed(2)}%
            </span>
          </div>
        </div>
      )}

      {quote?.liquidity.warning && (
        <p className="rounded-xl bg-[#F8ECD6] px-3 py-2 text-[11px] font-medium text-[#9A5B13]">
          {quote.liquidity.warning}
        </p>
      )}

      {error && (
        <p className="rounded-xl bg-[#F7E2E0] px-3 py-2 text-[11px] text-[#A62626]">
          {error}
        </p>
      )}

      {swapSig && (
        <a
          href={`https://solscan.io/tx/${swapSig}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 rounded-xl bg-[#E3F1E9] px-3 py-2 text-xs font-bold text-[#156141]"
        >
          Swap confirmed on Solscan
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      )}

      <button
        type="button"
        onClick={handleSwap}
        disabled={!connected || swapping || quoting || !quote}
        className="sapa-btn-primary w-full px-4 py-2.5 text-xs disabled:opacity-50"
      >
        {!connected
          ? "Connect Wallet to Swap"
          : swapping
          ? "Confirming on Solana..."
          : `Swap ${amount} ${paySymbol} → ${targetSymbol}`}
      </button>
    </div>
  );
}

function GuardInner() {
  const searchParams = useSearchParams();
  const { currency } = useCurrency();

  const initialTab = searchParams.get("tab") === "stocks" ? "stocks" : "shield";
  const initialMint = searchParams.get("mint") || "";

  const [tab, setTab] = useState<"shield" | "stocks">(initialTab);
  const [rates, setRates] = useState<MultiFiatRates | null>(null);

  // Shield state
  const [queryInput, setQueryInput] = useState(initialMint);
  const [searchResults, setSearchResults] = useState<SearchPoolResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [audit, setAudit] = useState<TokenShieldReport | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [copiedBlink, setCopiedBlink] = useState(false);

  // Stocks state
  const [stocks, setStocks] = useState<TokenizedStockItem[]>([]);
  const [stocksFilter, setStocksFilter] = useState("");
  const [loadingStocks, setLoadingStocks] = useState(false);
  const [stocksError, setStocksError] = useState<string | null>(null);
  const [selectedStockMint, setSelectedStockMint] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/rates", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: MultiFiatRates | null) => {
        if (data) setRates(data);
      })
      .catch(() => {});
  }, []);

  const runAudit = useCallback(async (mint: string) => {
    const clean = mint.trim();
    if (!clean) return;
    setAuditing(true);
    setAuditError(null);
    setSearchResults([]);
    try {
      const res = await fetch(`/api/shield/${encodeURIComponent(clean)}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as TokenShieldReport & { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not audit token.");
      setAudit(json);
    } catch (err) {
      setAudit(null);
      setAuditError(err instanceof Error ? err.message : "Audit failed.");
    } finally {
      setAuditing(false);
    }
  }, []);

  useEffect(() => {
    if (!initialMint) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void runAudit(initialMint);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialMint, runAudit]);

  const loadStocks = useCallback(async () => {
    setLoadingStocks(true);
    setStocksError(null);
    try {
      const res = await fetch("/api/stocks", { cache: "no-store" });
      const json = (await res.json()) as {
        stocks?: TokenizedStockItem[];
        error?: string;
      };
      if (!res.ok || !json.stocks) {
        throw new Error(json.error || "Failed to load Solana tokenized stocks.");
      }
      setStocks(json.stocks);
    } catch (err) {
      setStocksError(err instanceof Error ? err.message : "Failed to load stocks.");
    } finally {
      setLoadingStocks(false);
    }
  }, []);

  useEffect(() => {
    if (tab !== "stocks" || stocks.length > 0 || loadingStocks) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void loadStocks();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [tab, stocks.length, loadingStocks, loadStocks]);

  const handleShieldSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = queryInput.trim();
    if (!q) return;

    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)) {
      await runAudit(q);
      return;
    }

    setSearching(true);
    setAuditError(null);
    try {
      const res = await fetch(`/api/tokens/search?q=${encodeURIComponent(q)}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        results?: SearchPoolResult[];
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Search failed.");
      setSearchResults(json.results || []);
      if ((json.results || []).length === 0) {
        setAuditError("No Solana pools matched that query. Try pasting the exact mint address.");
      }
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : "Token search failed.");
    } finally {
      setSearching(false);
    }
  };

  const fx = rates?.usdToFiat[currency] ?? 1;
  const toFiat = (usd: number) => formatFiat(usd * fx, currency);

  const filteredStocks = stocks.filter((s) => {
    const q = stocksFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      s.symbol.toLowerCase().includes(q) ||
      s.referenceSymbol.toLowerCase().includes(q)
    );
  });

  return (
    <AppShell
      title="Guard & Grow"
      subtitle="Verify any Solana token in plain English before swapping, or buy live Solana tokenized stocks."
    >
      <div className="space-y-5">
        {/* Segmented Control */}
        <div className="mx-auto grid max-w-md grid-cols-2 gap-1.5 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] p-1.5 shadow-sm sm:mx-0">
          <button
            type="button"
            onClick={() => setTab("shield")}
            className={cn(
              "inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-full text-xs font-bold transition",
              tab === "shield"
                ? "bg-[#1B4332] text-[#FBF9F4] shadow-sm"
                : "text-[#655F56] hover:text-[#181613]"
            )}
          >
            <ShieldCheck className="h-4 w-4" />
            SAPA Shield
          </button>
          <button
            type="button"
            onClick={() => setTab("stocks")}
            className={cn(
              "inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-full text-xs font-bold transition",
              tab === "stocks"
                ? "bg-[#1B4332] text-[#FBF9F4] shadow-sm"
                : "text-[#655F56] hover:text-[#181613]"
            )}
          >
            <TrendingUp className="h-4 w-4" />
            Live Stocks (RWAs)
          </button>
        </div>

        {tab === "shield" ? (
          <div className="space-y-5">
            <form onSubmit={handleShieldSearch} className="sapa-card space-y-3 p-5 sm:p-6">
              <label className="text-xs font-bold text-[#181613]">
                Search a Solana token or paste its mint address
              </label>
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="sapa-input flex flex-1 items-center gap-2 px-3.5">
                  <Search className="h-4 w-4 shrink-0 text-[#655F56]" />
                  <input
                    type="text"
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                    placeholder="e.g. JUP, BONK, or Solana mint address"
                    className="font-mono-num min-w-0 flex-1 bg-transparent py-2.5 text-xs text-[#181613] outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching || auditing}
                  className="sapa-btn-primary w-full px-6 py-2.5 text-xs disabled:opacity-50 sm:w-auto"
                >
                  {searching || auditing ? "Checking..." : "Run Shield Check"}
                </button>
              </div>
              <p className="text-[11px] text-[#655F56]">
                Runs CoinGecko Token Info (mint/freeze), Top Holders, Top Pools, and recent
                DEX trades.
              </p>
            </form>

            {searchResults.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-[#655F56]">Select a Solana token</p>
                <div className="grid gap-2.5 md:grid-cols-2">
                  {searchResults.map((r) => (
                    <button
                      key={r.mint}
                      type="button"
                      onClick={() => {
                        setQueryInput(r.mint);
                        void runAudit(r.mint);
                      }}
                      className="sapa-card-soft flex w-full cursor-pointer items-center justify-between p-4 text-left transition hover:border-[#1B4332]/40"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-sm text-[#181613]">
                          {r.symbol}{" "}
                          <span className="font-normal text-xs text-[#655F56]">
                            ({r.poolName})
                          </span>
                        </p>
                        <p className="font-mono-num text-[11px] text-[#655F56]">
                          {shortenAddress(r.mint, 6)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-right">
                        <div className="text-xs">
                          <p className="font-mono-num font-bold text-[#181613]">
                            {r.priceUsd !== null ? toFiat(r.priceUsd) : "—"}
                          </p>
                          <p className="text-[10px] text-[#655F56]">
                            {r.liquidityUsd !== null
                              ? `Liq $${Math.round(r.liquidityUsd).toLocaleString("en-US")}`
                              : ""}
                          </p>
                        </div>
                        <ArrowRight className="h-4 w-4 text-[#1B4332]" />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {auditError && (
              <div className="flex items-start gap-2 rounded-2xl bg-[#F7E2E0] p-4 text-xs text-[#A62626]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{auditError}</span>
              </div>
            )}

            {auditing && <div className="sapa-card h-64 animate-pulse" />}

            {audit && !auditing && (
              <section className="grid items-start gap-6 lg:grid-cols-12">
                {/* Left: Verdict + Inline Jupiter Swap */}
                <div
                  className={cn(
                    "sapa-card p-6 lg:col-span-5",
                    audit.verdict === "SAFE" && "border-[#156141]/35 bg-[#E3F1E9]/70",
                    audit.verdict === "CAUTION" && "border-[#9A5B13]/35 bg-[#F8ECD6]/70",
                    audit.verdict === "AVOID" && "border-[#A62626]/35 bg-[#F7E2E0]/70"
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {audit.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={audit.imageUrl}
                          alt={audit.symbol}
                          className="h-11 w-11 rounded-full border border-[#E5DEC9] bg-[#FBF9F4]"
                        />
                      )}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-display text-xl font-extrabold text-[#181613]">
                            {audit.name} ({audit.symbol})
                          </h2>
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 text-[11px] font-extrabold",
                              audit.verdict === "SAFE" && "bg-[#156141] text-[#FBF9F4]",
                              audit.verdict === "CAUTION" && "bg-[#9A5B13] text-[#FBF9F4]",
                              audit.verdict === "AVOID" && "bg-[#A62626] text-[#FBF9F4]"
                            )}
                          >
                            {audit.verdict}
                          </span>
                        </div>
                        <p className="font-mono-num text-xs text-[#655F56]">
                          {audit.priceUsd !== null ? toFiat(audit.priceUsd) : "Unpriced"} ·{" "}
                          {shortenAddress(audit.mint, 5)}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        const origin = window.location.origin;
                        const blink = `https://dial.to/?action=solana-action:${encodeURIComponent(
                          `${origin}/api/actions/check/${audit.mint}`
                        )}`;
                        await navigator.clipboard.writeText(blink);
                        setCopiedBlink(true);
                        setTimeout(() => setCopiedBlink(false), 1800);
                      }}
                      className="sapa-btn-accent min-h-[36px] px-3.5 py-1.5 text-[11px]"
                    >
                      {copiedBlink ? (
                        <Check className="h-3.5 w-3.5 text-[#156141]" />
                      ) : (
                        <Zap className="h-3.5 w-3.5" />
                      )}
                      {copiedBlink ? "Copied" : "Share Blink"}
                    </button>
                  </div>

                  <p className="mt-4 text-sm font-bold text-[#181613]">{audit.verdictTitle}</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#655F56]">
                    {audit.verdictSummary}
                  </p>

                  {audit.mint !== WSOL_MINT && (
                    <InlineJupiterSwap
                      targetMint={audit.mint}
                      targetSymbol={audit.symbol}
                      targetDecimals={audit.decimals}
                    />
                  )}
                </div>

                {/* Right: Plain-English Checklist + Top Holders */}
                <div className="space-y-4 lg:col-span-7">
                  <div className="grid gap-3 sm:grid-cols-2">
                    {audit.checks.map((c) => (
                      <div key={c.key} className="sapa-card-soft p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {c.status === "good" && (
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#156141]" />
                            )}
                            {c.status === "warn" && (
                              <AlertTriangle className="h-4 w-4 shrink-0 text-[#9A5B13]" />
                            )}
                            {c.status === "bad" && (
                              <ShieldAlert className="h-4 w-4 shrink-0 text-[#A62626]" />
                            )}
                            {c.status === "unknown" && (
                              <AlertCircle className="h-4 w-4 shrink-0 text-[#655F56]" />
                            )}
                            <p className="text-xs font-bold text-[#181613]">{c.label}</p>
                          </div>
                        </div>
                        <p className="font-mono-num mt-2 text-xs font-bold text-[#1B4332]">
                          {c.value}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-[#655F56]">
                          {c.explanation}
                        </p>
                      </div>
                    ))}
                  </div>

                  {audit.topHolders.length > 0 && (
                    <div className="sapa-card-soft p-5">
                      <h3 className="font-display text-base font-bold text-[#181613]">
                        Top Holders
                      </h3>
                      <div className="mt-3 space-y-2">
                        {audit.topHolders.slice(0, 5).map((h) => (
                          <div
                            key={`${h.rank}-${h.address}`}
                            className="flex items-center justify-between text-xs"
                          >
                            <span className="font-mono-num text-[#655F56]">
                              #{h.rank} {h.label || shortenAddress(h.address, 5)}
                            </span>
                            <span className="font-mono-num font-bold text-[#181613]">
                              {h.percentage.toFixed(2)}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}
          </div>
        ) : (
          /* Live Solana Tokenized Stocks */
          <section className="space-y-4">
            <div className="sapa-input flex items-center gap-2 bg-[#FBF9F4] px-3.5">
              <Search className="h-4 w-4 shrink-0 text-[#655F56]" />
              <input
                type="text"
                value={stocksFilter}
                onChange={(e) => setStocksFilter(e.target.value)}
                placeholder="Filter live Solana stocks (e.g. NVDA, AAPL, TSLA)..."
                className="flex-1 bg-transparent py-2.5 text-xs text-[#181613] outline-none"
              />
            </div>

            {stocksError && (
              <div className="rounded-2xl bg-[#F7E2E0] p-4 text-xs text-[#A62626]">
                {stocksError}
              </div>
            )}

            {loadingStocks ? (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="sapa-card-soft h-36 animate-pulse" />
                <div className="sapa-card-soft h-36 animate-pulse" />
                <div className="sapa-card-soft h-36 animate-pulse" />
                <div className="sapa-card-soft h-36 animate-pulse" />
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredStocks.map((stock) => {
                  const isSelected = selectedStockMint === stock.solanaMint;
                  return (
                    <div key={stock.id} className="sapa-card flex flex-col justify-between p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          {stock.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={stock.imageUrl}
                              alt={stock.symbol}
                              className="h-10 w-10 shrink-0 rounded-full border border-[#E5DEC9] bg-[#FBF9F4]"
                            />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-xs font-bold">
                              {stock.referenceSymbol}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-display text-base font-bold text-[#181613]">
                              {stock.name}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#655F56]">
                              <span className="font-mono-num font-semibold text-[#181613]">
                                {stock.symbol}
                              </span>
                              <span>· {stock.issuer}</span>
                              {stock.solanaLiquidityUsd !== null && (
                                <span>
                                  · Liq $
                                  {Math.round(stock.solanaLiquidityUsd).toLocaleString("en-US")}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="font-mono-num text-base font-extrabold text-[#181613]">
                            {stock.onchainPriceUsd !== null
                              ? toFiat(stock.onchainPriceUsd)
                              : "—"}
                          </p>
                          {stock.spreadPct !== null && (
                            <span
                              className={cn(
                                "font-mono-num inline-block rounded-full px-2 py-0.5 text-[10px] font-bold",
                                Math.abs(stock.spreadPct) <= 1.5
                                  ? "bg-[#E3F1E9] text-[#156141]"
                                  : "bg-[#F8ECD6] text-[#9A5B13]"
                              )}
                            >
                              {stock.spreadPct >= 0 ? "+" : ""}
                              {stock.spreadPct.toFixed(2)}% vs {stock.referenceSymbol}
                            </span>
                          )}
                        </div>
                      </div>

                      <div>
                        <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#E5DEC9] pt-3">
                          <span className="font-mono-num text-[11px] text-[#655F56]">
                            Mint: {shortenAddress(stock.solanaMint, 5)}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setTab("shield");
                                setQueryInput(stock.solanaMint);
                                void runAudit(stock.solanaMint);
                              }}
                              className="sapa-btn-secondary min-h-[36px] px-3.5 py-1 text-xs"
                            >
                              Audit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedStockMint(isSelected ? null : stock.solanaMint)
                              }
                              className="sapa-btn-primary min-h-[36px] px-4 py-1 text-xs"
                            >
                              {isSelected ? "Close" : "Buy"}
                            </button>
                          </div>
                        </div>

                        {isSelected && (
                          <InlineJupiterSwap
                            targetMint={stock.solanaMint}
                            targetSymbol={stock.symbol}
                            targetDecimals={stock.decimals}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </AppShell>
  );
}

export default function GuardPage() {
  return (
    <Suspense
      fallback={
        <AppShell title="Guard & Grow">
          <div className="sapa-card h-56 animate-pulse" />
        </AppShell>
      }
    >
      <GuardInner />
    </Suspense>
  );
}
