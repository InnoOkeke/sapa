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
  Copy,
  ExternalLink,
  Loader2,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Unlock,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import { signAndSendBase64Transaction } from "@/lib/client-solana";
import { formatCompactUsd, formatFiat } from "@/lib/currencies";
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

function ShieldGatedSapaSwap({ audit }: { audit: TokenShieldReport }) {
  const { connection } = useConnection();
  const { publicKey, connected, sendTransaction } = useWallet();

  const [cautionConfirmed, setCautionConfirmed] = useState(false);
  const [avoidOverride, setAvoidOverride] = useState(false);

  const [payMint, setPayMint] = useState<string>(USDC_MINT);
  const [amount, setAmount] = useState("10");
  const [quote, setQuote] = useState<SwapQuotePayload | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const [swapSig, setSwapSig] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isUnlocked =
    audit.verdict === "SAFE" ||
    (audit.verdict === "CAUTION" && cautionConfirmed) ||
    (audit.verdict === "AVOID" && avoidOverride);

  const payDecimals = payMint === WSOL_MINT ? 9 : 6;
  const paySymbol = payMint === WSOL_MINT ? "SOL" : "USDC";
  const presets = payMint === WSOL_MINT ? ["0.1", "0.5", "1"] : ["5", "25", "100"];

  const fetchQuote = useCallback(async () => {
    if (!isUnlocked || audit.mint === WSOL_MINT) {
      setQuote(null);
      return;
    }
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
          outputMint: audit.mint,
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
  }, [amount, audit.mint, isUnlocked, payDecimals, payMint]);

  useEffect(() => {
    if (!isUnlocked) return;
    const timer = setTimeout(() => {
      void fetchQuote();
    }, 320);
    return () => clearTimeout(timer);
  }, [fetchQuote, isUnlocked]);

  const handleSwap = async () => {
    if (!connected || !publicKey || !quote || !isUnlocked) return;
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
        throw new Error(buildJson.error || "Could not build SAPA Swap transaction.");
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

  if (audit.mint === WSOL_MINT) {
    return (
      <div className="sapa-card p-5 text-xs text-[#655F56]">
        Native SOL check complete. Search any SPL token or live Solana stock to open SAPA
        Swap.
      </div>
    );
  }

  const outHuman = quote
    ? Number(quote.quote.outAmount) / 10 ** audit.decimals
    : null;

  return (
    <div className="sapa-card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "inline-flex h-8 w-8 items-center justify-center rounded-xl",
              isUnlocked
                ? "bg-[#E3F1E9] text-[#156141]"
                : audit.verdict === "CAUTION"
                ? "bg-[#F8ECD6] text-[#9A5B13]"
                : "bg-[#F7E2E0] text-[#A62626]"
            )}
          >
            {isUnlocked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
          </span>
          <div>
            <h3 className="font-display text-base font-extrabold text-[#181613]">
              SAPA Swap
            </h3>
            <p className="text-[11px] font-medium text-[#655F56]">
              {audit.verdict === "SAFE"
                ? "Shield passed — swap unlocked"
                : audit.verdict === "CAUTION"
                ? cautionConfirmed
                  ? "Caution acknowledged — swap unlocked"
                  : "Caution flags found — confirm to unlock"
                : avoidOverride
                ? "High-risk override active"
                : "Locked by SAPA Shield"}
            </p>
          </div>
        </div>

        <span
          className={cn(
            "rounded-full px-2.5 py-1 text-[10px] font-bold uppercase",
            isUnlocked
              ? "bg-[#E3F1E9] text-[#156141]"
              : "bg-[#EAE2D3] text-[#655F56]"
          )}
        >
          {isUnlocked ? "Step 2: Ready" : "Shield Gate"}
        </span>
      </div>

      {/* Shield Gate Prompts */}
      {audit.verdict === "CAUTION" && !cautionConfirmed && (
        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[#9A5B13]/30 bg-[#F8ECD6]/70 p-3.5 text-xs text-[#181613]">
          <input
            type="checkbox"
            checked={cautionConfirmed}
            onChange={(e) => setCautionConfirmed(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[#1B4332]"
          />
          <span className="leading-relaxed">
            I reviewed the caution flags above (holder concentration, mint authority, or
            pool depth) and want to unlock <strong>SAPA Swap</strong> for {audit.symbol}.
          </span>
        </label>
      )}

      {audit.verdict === "AVOID" && !avoidOverride && (
        <div className="space-y-3 rounded-2xl border border-[#A62626]/30 bg-[#F7E2E0]/80 p-4">
          <div className="flex items-start gap-2.5 text-xs text-[#A62626]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">SAPA Swap is locked for your protection</p>
              <p className="mt-0.5 leading-relaxed text-[#181613]">
                {audit.verdictSummary}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAvoidOverride(true)}
            className="sapa-btn-secondary min-h-[38px] w-full border-[#A62626]/40 px-4 py-2 text-xs text-[#A62626]"
          >
            Unlock anyway (high risk)
          </button>
        </div>
      )}

      {isUnlocked && (
        <div className="space-y-3">
          {/* Pay With Toggle + Presets */}
          <div className="rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#655F56]">
                You Pay
              </span>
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
                      setAmount(mint === WSOL_MINT ? "0.25" : "25");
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

            <div className="mt-2.5 flex items-center gap-2">
              <input
                type="number"
                step="any"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="sapa-input font-mono-num w-full bg-[#FBF9F4] px-3.5 py-2 text-base font-extrabold"
              />
              <span className="font-mono-num shrink-0 text-xs font-bold text-[#181613]">
                {paySymbol}
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-3 gap-1.5">
              {presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmount(preset)}
                  className={cn(
                    "font-mono-num cursor-pointer rounded-full border py-1.5 text-[11px] font-bold transition",
                    amount === preset
                      ? "border-[#1B4332] bg-[#E3F1E9] text-[#1B4332]"
                      : "border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56] hover:text-[#181613]"
                  )}
                >
                  {paySymbol === "USDC" ? `$${preset}` : `${preset} SOL`}
                </button>
              ))}
            </div>
          </div>

          {/* Receive Box */}
          <div className="rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4] p-3.5">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[#655F56]">
              <span>You Receive</span>
              {quoting && (
                <span className="inline-flex items-center gap-1 normal-case text-[#1B4332]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Quoting...
                </span>
              )}
            </div>
            <p className="font-display font-mono-num mt-1.5 text-xl font-extrabold text-[#1B4332]">
              {outHuman !== null
                ? `${outHuman.toLocaleString("en-US", {
                    maximumFractionDigits: 6,
                  })} ${audit.symbol}`
                : "—"}
            </p>
            {quote && (
              <div className="mt-2 flex items-center justify-between border-t border-[#E5DEC9]/70 pt-2 text-[11px] text-[#655F56]">
                <span>Price impact</span>
                <span className="font-mono-num font-bold text-[#181613]">
                  {Number(quote.quote.priceImpactPct || 0).toFixed(2)}%
                </span>
              </div>
            )}
          </div>

          {quote?.liquidity.warning && (
            <p className="rounded-2xl bg-[#F8ECD6] px-3.5 py-2.5 text-xs font-medium text-[#9A5B13]">
              {quote.liquidity.warning}
            </p>
          )}

          {error && (
            <p className="rounded-2xl bg-[#F7E2E0] px-3.5 py-2.5 text-xs text-[#A62626]">
              {error}
            </p>
          )}

          {swapSig && (
            <a
              href={`https://solscan.io/tx/${swapSig}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#E3F1E9] px-4 py-3 text-xs font-bold text-[#156141]"
            >
              SAPA Swap confirmed on Solscan
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}

          <button
            type="button"
            onClick={handleSwap}
            disabled={!connected || swapping || quoting || !quote}
            className="sapa-btn-primary w-full px-5 py-3 text-sm disabled:opacity-50"
          >
            {!connected
              ? "Connect Wallet to Swap"
              : swapping
              ? "Confirming on Solana..."
              : `SAPA Swap ${amount} ${paySymbol} → ${audit.symbol}`}
          </button>
        </div>
      )}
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

  // Shield + Swap state
  const [queryInput, setQueryInput] = useState(initialMint);
  const [searchResults, setSearchResults] = useState<SearchPoolResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [audit, setAudit] = useState<TokenShieldReport | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [copiedBlink, setCopiedBlink] = useState(false);

  // Live Stocks state
  const [stocks, setStocks] = useState<TokenizedStockItem[]>([]);
  const [stocksFilter, setStocksFilter] = useState("");
  const [loadingStocks, setLoadingStocks] = useState(false);
  const [stocksError, setStocksError] = useState<string | null>(null);
  const [copiedMint, setCopiedMint] = useState<string | null>(null);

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

  const handleShieldAndSwapStock = (mint: string) => {
    setTab("shield");
    setQueryInput(mint);
    void runAudit(mint);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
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
      s.referenceSymbol.toLowerCase().includes(q) ||
      s.issuer.toLowerCase().includes(q)
    );
  });

  return (
    <AppShell
      title="SAPA Swap"
      subtitle="Run a live SAPA Shield check before every swap, or browse live Solana tokenized stocks."
    >
      <div className="space-y-5">
        {/* Segmented Control */}
        <div className="grid w-full grid-cols-2 gap-1.5 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] p-1.5 shadow-sm sm:max-w-md">
          <button
            type="button"
            onClick={() => setTab("shield")}
            className={cn(
              "inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-full text-xs font-bold transition",
              tab === "shield"
                ? "bg-[#1B4332] text-[#FBF9F4] shadow-sm"
                : "text-[#655F56] hover:text-[#181613]"
            )}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>SAPA Swap</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("stocks")}
            className={cn(
              "inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-full text-xs font-bold transition",
              tab === "stocks"
                ? "bg-[#1B4332] text-[#FBF9F4] shadow-sm"
                : "text-[#655F56] hover:text-[#181613]"
            )}
          >
            <TrendingUp className="h-4 w-4" />
            <span>Live Stocks</span>
            {stocks.length > 0 && (
              <span
                className={cn(
                  "font-mono-num rounded-full px-1.5 py-0.5 text-[10px]",
                  tab === "stocks"
                    ? "bg-[#FBF9F4]/20 text-[#FBF9F4]"
                    : "bg-[#EAE2D3] text-[#181613]"
                )}
              >
                {stocks.length}
              </span>
            )}
          </button>
        </div>

        {tab === "shield" ? (
          <div className="space-y-5">
            {/* 2-Step Gate Indicator */}
            <div className="flex items-center gap-2 text-xs font-bold">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1B4332] px-3 py-1.5 text-[#FBF9F4]">
                <span className="font-mono-num">1</span>
                Shield Check
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-[#655F56]" />
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 transition",
                  audit
                    ? "border-[#1B4332]/30 bg-[#E3F1E9] text-[#1B4332]"
                    : "border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56]"
                )}
              >
                <span className="font-mono-num">2</span>
                SAPA Swap
              </span>
            </div>

            {/* Search / Mint Form */}
            <form onSubmit={handleShieldSearch} className="sapa-card space-y-3 p-5 sm:p-6">
              <label className="text-xs font-bold text-[#181613]">
                Scan any Solana token before swapping
              </label>
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="sapa-input flex flex-1 items-center gap-2 px-3.5">
                  <Search className="h-4 w-4 shrink-0 text-[#655F56]" />
                  <input
                    type="text"
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                    placeholder="e.g. JUP, BONK, or paste Solana mint..."
                    className="font-mono-num min-w-0 flex-1 bg-transparent py-2.5 text-xs text-[#181613] outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching || auditing}
                  className="sapa-btn-primary w-full px-6 py-2.5 text-xs disabled:opacity-50 sm:w-auto"
                >
                  {searching || auditing ? "Scanning..." : "Run Shield Check"}
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-[#655F56]">
                SAPA Swap stays locked until CoinGecko verifies mint/freeze authority, top-10
                holders, pool liquidity, and recent DEX pressure.
              </p>
            </form>

            {searchResults.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-xs font-bold text-[#655F56]">Select a Solana token to check</p>
                <div className="grid gap-2.5 md:grid-cols-2">
                  {searchResults.map((r) => (
                    <button
                      key={r.mint}
                      type="button"
                      onClick={() => {
                        setQueryInput(r.mint);
                        void runAudit(r.mint);
                      }}
                      className="sapa-card-soft flex w-full cursor-pointer items-center justify-between gap-3 p-4 text-left transition hover:border-[#1B4332]/40"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-[#181613]">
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
                          <p className="font-mono-num text-[10px] text-[#655F56]">
                            {r.liquidityUsd !== null
                              ? `Liq ${formatCompactUsd(r.liquidityUsd)}`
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

            {!audit && !auditing && !auditError && searchResults.length === 0 && (
              <div className="sapa-card-soft flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
                <div>
                  <p className="font-display text-base font-bold text-[#181613]">
                    Want to save in tokenized US stocks instead?
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#655F56]">
                    Browse live Solana stocks compared against their real-world price, then
                    run SAPA Shield &amp; Swap in one tap.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab("stocks")}
                  className="sapa-btn-secondary w-full shrink-0 px-4 py-2.5 text-xs sm:w-auto"
                >
                  <TrendingUp className="h-3.5 w-3.5 text-[#1B4332]" />
                  Browse Live Stocks
                </button>
              </div>
            )}

            {audit && !auditing && (
              <section className="grid items-start gap-6 lg:grid-cols-12">
                {/* Left Column: Verdict + Shield-Gated SAPA Swap */}
                <div className="space-y-4 lg:col-span-5">
                  <div
                    className={cn(
                      "sapa-card p-5 sm:p-6",
                      audit.verdict === "SAFE" && "border-[#156141]/35 bg-[#E3F1E9]/70",
                      audit.verdict === "CAUTION" && "border-[#9A5B13]/35 bg-[#F8ECD6]/70",
                      audit.verdict === "AVOID" && "border-[#A62626]/35 bg-[#F7E2E0]/70"
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        {audit.imageUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={audit.imageUrl}
                            alt={audit.symbol}
                            className="h-11 w-11 shrink-0 rounded-full border border-[#E5DEC9] bg-[#FBF9F4]"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="font-display truncate text-xl font-extrabold text-[#181613]">
                              {audit.symbol}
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
                          <p className="truncate text-xs text-[#655F56]">{audit.name}</p>
                          <p className="font-mono-num mt-0.5 text-xs font-bold text-[#181613]">
                            {audit.priceUsd !== null ? toFiat(audit.priceUsd) : "Unpriced"} ·{" "}
                            {audit.liquidityUsd !== null
                              ? `Liq ${formatCompactUsd(audit.liquidityUsd)}`
                              : "No pool"}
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

                    <p className="mt-4 text-sm font-bold text-[#181613]">
                      {audit.verdictTitle}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#655F56]">
                      {audit.verdictSummary}
                    </p>
                  </div>

                  {/* Step 2: Shield-Gated SAPA Swap */}
                  <ShieldGatedSapaSwap key={audit.mint} audit={audit} />
                </div>

                {/* Right Column: Plain-English Shield Checklist + Top Holders */}
                <div className="space-y-4 lg:col-span-7">
                  <div className="grid gap-3 sm:grid-cols-2">
                    {audit.checks.map((c) => (
                      <div key={c.key} className="sapa-card-soft p-4">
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
                      <div className="mt-3 space-y-2.5">
                        {audit.topHolders.slice(0, 5).map((h) => (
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
                                style={{ width: `${Math.min(100, Math.max(2, h.percentage))}%` }}
                              />
                            </div>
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
          /* Mobile-Polished Live Solana Tokenized Stocks */
          <section className="space-y-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="sapa-input flex flex-1 items-center gap-2 bg-[#FBF9F4] px-3.5">
                <Search className="h-4 w-4 shrink-0 text-[#655F56]" />
                <input
                  type="text"
                  value={stocksFilter}
                  onChange={(e) => setStocksFilter(e.target.value)}
                  placeholder="Search live Solana stocks (NVDA, AAPL, TSLA, xStocks, Ondo)..."
                  className="flex-1 bg-transparent py-2.5 text-xs text-[#181613] outline-none"
                />
              </div>
              {stocks.length > 0 && (
                <span className="sapa-pill shrink-0 self-start sm:self-auto">
                  {filteredStocks.length} live on Solana
                </span>
              )}
            </div>

            {stocksError && (
              <div className="rounded-2xl bg-[#F7E2E0] p-4 text-xs text-[#A62626]">
                {stocksError}
              </div>
            )}

            {loadingStocks ? (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="sapa-card-soft h-44 animate-pulse" />
                <div className="sapa-card-soft h-44 animate-pulse" />
                <div className="sapa-card-soft h-44 animate-pulse" />
                <div className="sapa-card-soft h-44 animate-pulse" />
              </div>
            ) : filteredStocks.length === 0 ? (
              <div className="sapa-card-soft p-6 text-center text-xs text-[#655F56]">
                No live Solana tokenized stocks matched &ldquo;{stocksFilter}&rdquo;.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredStocks.map((stock) => {
                  const spreadFair =
                    stock.spreadPct !== null && Math.abs(stock.spreadPct) <= 1.5;

                  return (
                    <article
                      key={stock.id}
                      className="sapa-card flex flex-col justify-between gap-4 p-4 sm:p-5"
                    >
                      {/* Header: Logo + Full Name + Price */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          {stock.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={stock.imageUrl}
                              alt={stock.symbol}
                              className="h-11 w-11 shrink-0 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] object-cover"
                            />
                          ) : (
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-xs font-extrabold text-[#181613]">
                              {stock.referenceSymbol}
                            </div>
                          )}

                          <div className="min-w-0">
                            <h3 className="font-display text-base font-bold leading-snug text-[#181613]">
                              {stock.name}
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span className="font-mono-num rounded-full bg-[#EAE2D3] px-2 py-0.5 text-[10px] font-bold text-[#181613]">
                                {stock.symbol}
                              </span>
                              <span className="text-[11px] font-medium text-[#655F56]">
                                {stock.issuer}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="font-mono-num text-lg font-extrabold text-[#181613]">
                            {stock.onchainPriceUsd !== null
                              ? toFiat(stock.onchainPriceUsd)
                              : "—"}
                          </p>
                          {stock.priceChange24hPct !== null && (
                            <p
                              className={cn(
                                "font-mono-num text-[11px] font-bold",
                                stock.priceChange24hPct >= 0
                                  ? "text-[#156141]"
                                  : "text-[#A62626]"
                              )}
                            >
                              {stock.priceChange24hPct >= 0 ? "+" : ""}
                              {stock.priceChange24hPct.toFixed(2)}% 24h
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Clean 2-Tile Mobile Metrics */}
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="rounded-2xl bg-[#F4EFE6] p-3">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-[#655F56]">
                            vs {stock.referenceSymbol} Ref
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {stock.spreadPct !== null ? (
                              <span
                                className={cn(
                                  "font-mono-num rounded-full px-2 py-0.5 text-[11px] font-bold",
                                  spreadFair
                                    ? "bg-[#E3F1E9] text-[#156141]"
                                    : "bg-[#F8ECD6] text-[#9A5B13]"
                                )}
                              >
                                {stock.spreadPct >= 0 ? "+" : ""}
                                {stock.spreadPct.toFixed(2)}%
                              </span>
                            ) : (
                              <span className="text-xs text-[#655F56]">—</span>
                            )}
                          </div>
                          {stock.referencePriceUsd !== null && (
                            <p className="font-mono-num mt-1 text-[11px] text-[#655F56]">
                              Ref {toFiat(stock.referencePriceUsd)}
                            </p>
                          )}
                        </div>

                        <div className="rounded-2xl bg-[#F4EFE6] p-3">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-[#655F56]">
                            Solana Liquidity
                          </p>
                          <p className="font-mono-num mt-1 text-sm font-extrabold text-[#181613]">
                            {stock.solanaLiquidityUsd !== null
                              ? formatCompactUsd(stock.solanaLiquidityUsd)
                              : "No pool"}
                          </p>
                          {stock.solanaVolume24hUsd !== null && (
                            <p className="font-mono-num mt-0.5 text-[11px] text-[#655F56]">
                              24h Vol {formatCompactUsd(stock.solanaVolume24hUsd)}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Clean Action Footer (Always Shield-First) */}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleShieldAndSwapStock(stock.solanaMint)}
                          className="sapa-btn-primary flex-1 px-4 py-2.5 text-xs"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          Shield Check &amp; SAPA Swap
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(stock.solanaMint);
                            setCopiedMint(stock.solanaMint);
                            setTimeout(() => setCopiedMint(null), 1500);
                          }}
                          title={`Copy mint ${stock.solanaMint}`}
                          className="sapa-btn-secondary h-11 w-11 shrink-0 p-0"
                          aria-label={`Copy ${stock.symbol} Solana mint`}
                        >
                          {copiedMint === stock.solanaMint ? (
                            <Check className="h-4 w-4 text-[#156141]" />
                          ) : (
                            <Copy className="h-4 w-4 text-[#655F56]" />
                          )}
                        </button>
                      </div>
                    </article>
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
        <AppShell title="SAPA Swap">
          <div className="sapa-card h-56 animate-pulse" />
        </AppShell>
      }
    >
      <GuardInner />
    </Suspense>
  );
}
