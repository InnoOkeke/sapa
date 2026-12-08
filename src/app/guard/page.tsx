"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  History,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Wallet,
  Zap,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { WalletHygienePanel } from "@/components/guard/WalletHygienePanel";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import { ShieldGatedSapaSwap } from "@/components/swap/ShieldGatedSapaSwap";
import { formatCompactUsd, formatTokenPrice } from "@/lib/currencies";
import type {
  MultiFiatRates,
  TokenShieldReport,
  WalletShieldScanResponse,
} from "@/lib/types";
import { cn, shortenAddress } from "@/lib/utils";

interface SearchPoolResult {
  mint: string;
  symbol: string;
  name: string;
  poolName: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
}

function GuardInner() {
  const searchParams = useSearchParams();
  const { publicKey, connected } = useWallet();
  const { currency } = useCurrency();

  const initialMint = searchParams.get("mint") || "";
  const initialMode = searchParams.get("mode") === "wallet" ? "wallet" : "check";

  const [mode, setMode] = useState<"check" | "wallet">(initialMode);
  const [rates, setRates] = useState<MultiFiatRates | null>(null);

  // Shield + Swap state
  const [queryInput, setQueryInput] = useState(initialMint);
  const [searchResults, setSearchResults] = useState<SearchPoolResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [audit, setAudit] = useState<TokenShieldReport | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [copiedBlink, setCopiedBlink] = useState(false);

  // Wallet Shield Scan state
  const [walletScan, setWalletScan] = useState<WalletShieldScanResponse | null>(null);
  const [scanningWallet, setScanningWallet] = useState(false);
  const [walletScanError, setWalletScanError] = useState<string | null>(null);

  const walletAddress = connected && publicKey ? publicKey.toBase58() : "";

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

  const runWalletScan = useCallback(async (addr: string) => {
    if (!addr) return;
    setScanningWallet(true);
    setWalletScanError(null);
    try {
      const res = await fetch(
        `/api/shield/wallet?address=${encodeURIComponent(addr)}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as WalletShieldScanResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not scan wallet holdings.");
      setWalletScan(json);
    } catch (err) {
      setWalletScanError(
        err instanceof Error ? err.message : "Failed to scan connected wallet."
      );
    } finally {
      setScanningWallet(false);
    }
  }, []);

  useEffect(() => {
    if (mode !== "wallet" || !walletAddress) return;
    if (walletScan?.walletAddress === walletAddress) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void runWalletScan(walletAddress);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [mode, runWalletScan, walletAddress, walletScan?.walletAddress]);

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
  const toFiat = (usd: number) => formatTokenPrice(usd * fx, currency);

  return (
    <AppShell
      title="SAPA Swap"
      subtitle="Shield-gated Solana token swaps: verify mint authority, freeze risk, holders, and pool depth before aping into new SPL tokens."
    >
      <div className="space-y-5">
        {/* Mode Switcher */}
        <div className="inline-flex rounded-full border border-[#E5DEC9] bg-[#FBF9F4] p-1">
          <button
            type="button"
            onClick={() => setMode("check")}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition",
              mode === "check"
                ? "bg-[#1B4332] text-[#FBF9F4] shadow-xs"
                : "text-[#655F56] hover:text-[#181613]"
            )}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Check Token &amp; Swap
          </button>
          <button
            type="button"
            onClick={() => setMode("wallet")}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition",
              mode === "wallet"
                ? "bg-[#1B4332] text-[#FBF9F4] shadow-xs"
                : "text-[#655F56] hover:text-[#181613]"
            )}
          >
            <Wallet className="h-3.5 w-3.5" />
            Scan My Wallet
          </button>
        </div>

        {mode === "wallet" ? (
          <div className="space-y-4">
            {!walletAddress ? (
              <div className="sapa-card space-y-2 p-6 text-center">
                <p className="font-display text-lg font-extrabold text-[#181613]">
                  Connect your Solana wallet to run a portfolio Shield scan
                </p>
                <p className="text-xs text-[#655F56]">
                  SAPA scans your held SPL tokens for honeypot sell routes, freeze/mint
                  authorities, trapped rent SOL in empty accounts, and active spender approvals.
                </p>
              </div>
            ) : (
              <>
                <div className="sapa-card flex flex-wrap items-center justify-between gap-3 p-5">
                  <div>
                    <h2 className="font-display text-base font-extrabold text-[#181613]">
                      Wallet Risk Audit · {shortenAddress(walletAddress, 5)}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#655F56]">
                      {walletScan
                        ? `Scanned ${walletScan.scannedCount} tokens (${walletScan.skippedBaseAssetsCount} SOL/stablecoins skipped).`
                        : "Auditing held SPL tokens via CoinGecko + live Jupiter sell simulation."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void runWalletScan(walletAddress)}
                    disabled={scanningWallet}
                    className="sapa-btn-primary px-4 py-2 text-xs disabled:opacity-50"
                  >
                    {scanningWallet ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    {scanningWallet ? "Scanning Wallet..." : "Re-scan Wallet"}
                  </button>
                </div>

                {walletScanError && (
                  <div className="flex items-start gap-2 rounded-2xl bg-[#F7E2E0] p-4 text-xs text-[#A62626]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{walletScanError}</span>
                  </div>
                )}

                {scanningWallet && !walletScan && (
                  <div className="sapa-card h-56 animate-pulse" />
                )}

                {walletScan && (
                  <>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="sapa-card-soft border-[#A62626]/25 bg-[#F7E2E0]/50 p-4">
                        <p className="text-[11px] font-semibold text-[#A62626]">Avoid</p>
                        <p className="font-mono-num mt-1 text-2xl font-extrabold text-[#A62626]">
                          {walletScan.avoidCount}
                        </p>
                      </div>
                      <div className="sapa-card-soft border-[#9A5B13]/25 bg-[#F8ECD6]/50 p-4">
                        <p className="text-[11px] font-semibold text-[#9A5B13]">Caution</p>
                        <p className="font-mono-num mt-1 text-2xl font-extrabold text-[#9A5B13]">
                          {walletScan.cautionCount}
                        </p>
                      </div>
                      <div className="sapa-card-soft border-[#156141]/25 bg-[#E3F1E9]/50 p-4">
                        <p className="text-[11px] font-semibold text-[#156141]">Safe</p>
                        <p className="font-mono-num mt-1 text-2xl font-extrabold text-[#156141]">
                          {walletScan.safeCount}
                        </p>
                      </div>
                      <div className="sapa-card-soft p-4">
                        <p className="text-[11px] font-semibold text-[#655F56]">Risk Worsened</p>
                        <p className="font-mono-num mt-1 text-2xl font-extrabold text-[#181613]">
                          {walletScan.worsenedCount}
                        </p>
                      </div>
                    </div>

                    {walletScan.hygiene ? (
                      <WalletHygienePanel
                        walletAddress={walletAddress}
                        hygiene={walletScan.hygiene}
                        solFiatPrice={rates?.solFiat[currency] ?? null}
                        currency={currency}
                        onActionComplete={() => runWalletScan(walletAddress)}
                      />
                    ) : walletScan.hygieneError ? (
                      <div className="sapa-card-soft space-y-1.5 border-[#9A5B13]/25 bg-[#F8ECD6]/55 p-4 text-xs">
                        <p className="font-bold text-[#181613]">
                          Reclaim Rent SOL &amp; Token Approvals
                        </p>
                        <p className="leading-relaxed text-[#655F56]">
                          {walletScan.hygieneError}
                        </p>
                      </div>
                    ) : null}

                    {walletScan.items.length === 0 ? (
                      <div className="sapa-card-soft p-6 text-xs text-[#655F56]">
                        Only SOL or major stablecoins were detected — zero risky SPL tokens
                        found in this wallet.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {walletScan.items.map((item) => (
                          <div
                            key={item.mint}
                            className="sapa-card-soft flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              {item.imageUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={item.imageUrl}
                                  alt={item.symbol}
                                  className="h-10 w-10 shrink-0 rounded-full border border-[#E5DEC9] bg-[#FBF9F4]"
                                />
                              ) : (
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-xs font-extrabold text-[#181613]">
                                  {item.symbol.slice(0, 3)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-display text-sm font-extrabold text-[#181613]">
                                    {item.symbol}
                                  </span>
                                  <span
                                    className={cn(
                                      "rounded-full px-2 py-0.5 text-[10px] font-extrabold",
                                      item.verdict === "SAFE" &&
                                        "bg-[#156141] text-[#FBF9F4]",
                                      item.verdict === "CAUTION" &&
                                        "bg-[#9A5B13] text-[#FBF9F4]",
                                      item.verdict === "AVOID" &&
                                        "bg-[#A62626] text-[#FBF9F4]"
                                    )}
                                  >
                                    {item.verdict} · {item.riskScore}/100
                                  </span>
                                  {item.canSell === false && (
                                    <span className="rounded-full bg-[#F7E2E0] px-2 py-0.5 text-[10px] font-bold text-[#A62626]">
                                      Sell Blocked
                                    </span>
                                  )}
                                  {item.history?.trend === "worsened" && (
                                    <span className="rounded-full bg-[#F7E2E0] px-2 py-0.5 text-[10px] font-bold text-[#A62626]">
                                      Risk Worsened
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 truncate text-xs text-[#655F56]">
                                  Bal{" "}
                                  <span className="font-mono-num font-semibold text-[#181613]">
                                    {item.uiAmount.toLocaleString("en-US", {
                                      maximumFractionDigits: 4,
                                    })}
                                  </span>
                                  {item.valueUsd !== null && ` (${toFiat(item.valueUsd)})`} ·{" "}
                                  {item.verdictTitle}
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setQueryInput(item.mint);
                                setMode("check");
                                void runAudit(item.mint);
                              }}
                              className="sapa-btn-secondary min-h-[38px] shrink-0 px-4 py-1.5 text-xs"
                            >
                              Inspect Report
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        ) : (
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
                    Want CoinGecko-verified US stocks or commodities instead?
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#655F56]">
                    Browse trending tokens, US equities, ETFs, and tokenized gold/silver with
                    direct Buy &amp; Sell in Markets — no Shield check needed for RWAs.
                  </p>
                </div>
                <Link
                  href="/markets?tab=stocks"
                  className="sapa-btn-secondary w-full shrink-0 px-4 py-2.5 text-xs sm:w-auto"
                >
                  <TrendingUp className="h-3.5 w-3.5 text-[#1B4332]" />
                  Open Markets
                </Link>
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
                            <span className="font-mono-num rounded-full bg-[#FBF9F4] px-2.5 py-0.5 text-[11px] font-bold text-[#181613]">
                              Score {audit.riskScore}/100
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
                          const blink = `${origin}/blink?action=solana-action:${encodeURIComponent(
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

                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#FBF9F4]/80">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          audit.verdict === "SAFE"
                            ? "bg-[#156141]"
                            : audit.verdict === "CAUTION"
                            ? "bg-[#9A5B13]"
                            : "bg-[#A62626]"
                        )}
                        style={{ width: `${Math.max(4, audit.riskScore)}%` }}
                      />
                    </div>

                    <p className="mt-3.5 text-sm font-bold text-[#181613]">
                      {audit.verdictTitle}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#655F56]">
                      {audit.verdictSummary}
                    </p>

                    {audit.history?.trend === "worsened" && (
                      <div className="mt-3 flex items-start gap-2 rounded-2xl border border-[#A62626]/30 bg-[#F7E2E0] p-3 text-xs text-[#A62626]">
                        <History className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          <strong>Risk worsened since last scan:</strong> shifted from{" "}
                          {audit.history.previousVerdict} ({audit.history.previousRiskScore}
                          /100) to {audit.verdict} ({audit.riskScore}/100).
                        </span>
                      </div>
                    )}

                    {audit.history?.trend === "improved" && (
                      <div className="mt-3 flex items-start gap-2 rounded-2xl border border-[#156141]/25 bg-[#E3F1E9] p-3 text-xs text-[#156141]">
                        <History className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          <strong>Safety improved since last scan:</strong> moved from{" "}
                          {audit.history.previousVerdict} ({audit.history.previousRiskScore}
                          /100) to {audit.verdict} ({audit.riskScore}/100).
                        </span>
                      </div>
                    )}

                    {audit.history?.trend === "unchanged" && audit.history.scanCount > 0 && (
                      <p className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#655F56]">
                        <History className="h-3 w-3" />
                        Verified across {audit.history.scanCount + 1} SAPA scans
                      </p>
                    )}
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
                        {c.whyItMatters && (
                          <p className="mt-2 border-t border-[#E5DEC9]/70 pt-2 text-[11px] leading-relaxed text-[#655F56]">
                            {c.whyItMatters}
                          </p>
                        )}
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
