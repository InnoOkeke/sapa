"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { ExternalLink, Loader2, Lock, ShieldAlert, Unlock } from "lucide-react";
import {
  SlippageControl,
  readSavedSlippageBps,
} from "@/components/swap/SlippageControl";
import { USDC_MINT, WSOL_MINT, evaluateSwapBalance } from "@/lib/balance-check";
import { WsolWrapUnwrapCard } from "@/components/swap/WsolWrapUnwrapCard";
import {
  pollSignatureStatusOnce,
  signAndSendBase64Transaction,
} from "@/lib/client-solana";
import type { TokenShieldReport, WalletHolding, WalletSummaryResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

function decimalStringToRaw(valStr: string, decimals: number): string | null {
  const cleaned = valStr.trim();
  if (!/^\d*\.?\d+$/.test(cleaned)) return null;
  const [wholeRaw = "0", fracRaw = ""] = cleaned.split(".");
  const zero = BigInt(0);
  if (decimals <= 0) {
    const raw = BigInt(wholeRaw || "0");
    return raw > zero ? raw.toString() : null;
  }
  const fracPadded = fracRaw.slice(0, decimals).padEnd(decimals, "0");
  const raw = BigInt(`${wholeRaw || "0"}${fracPadded}`);
  return raw > zero ? raw.toString() : null;
}

function formatRawAmountUi(rawStr: string, decimals: number): string {
  try {
    const zero = BigInt(0);
    const raw = BigInt(rawStr);
    if (raw <= zero) return "0";
    if (decimals <= 0) return raw.toString();
    const base = BigInt(`1${"0".repeat(decimals)}`);
    const whole = raw / base;
    const frac = raw % base;
    if (frac === zero) return whole.toString();
    const fracPadded = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
    return `${whole.toString()}.${fracPadded}`;
  } catch {
    return "0";
  }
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

/**
 * 2-step SAPA Swap widget locked behind live CoinGecko SAPA Shield verification.
 */
export function ShieldGatedSapaSwap({
  audit,
  holdings,
  onSwapSuccess,
}: {
  audit: TokenShieldReport;
  holdings?: WalletHolding[];
  onSwapSuccess?: () => void;
}) {
  const { connection } = useConnection();
  const { publicKey, connected, wallet, sendTransaction, signTransaction } = useWallet();

  const [fetchedHoldings, setFetchedHoldings] = useState<{
    wallet: string;
    items: WalletHolding[];
  } | null>(null);
  const [fetchingBalances, setFetchingBalances] = useState(false);

  const walletAddr = connected && publicKey ? publicKey.toBase58() : "";

  useEffect(() => {
    if (!walletAddr || holdings !== undefined) return;
    let cancelled = false;
    Promise.resolve().then(async () => {
      if (cancelled) return;
      setFetchingBalances(true);
      try {
        const res = await fetch(`/api/wallet/${encodeURIComponent(walletAddr)}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as WalletSummaryResponse;
        if (!cancelled) {
          setFetchedHoldings({ wallet: walletAddr, items: json.holdings || [] });
        }
      } catch {
        // Server still enforces live balance before signing
      } finally {
        if (!cancelled) setFetchingBalances(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [holdings, walletAddr]);

  const activeHoldings = useMemo(
    () =>
      holdings !== undefined
        ? holdings
        : fetchedHoldings?.wallet === walletAddr
        ? fetchedHoldings.items
        : [],
    [fetchedHoldings, holdings, walletAddr],
  );

  const balancesReady =
    !walletAddr ||
    holdings !== undefined ||
    fetchedHoldings?.wallet === walletAddr;
  const loadingBalances = Boolean(walletAddr && !balancesReady && fetchingBalances);

  const [cautionConfirmed, setCautionConfirmed] = useState(false);
  const [avoidOverride, setAvoidOverride] = useState(false);

  const [tradeMode, setTradeMode] = useState<"buy" | "sell" | "wrap">("buy");
  const [counterMint, setCounterMint] = useState<string>(USDC_MINT);
  const [amount, setAmount] = useState("10");
  const [exactRawAmount, setExactRawAmount] = useState<string | null>(null);
  const [slippageBps, setSlippageBps] = useState<number>(() => readSavedSlippageBps());
  const [quote, setQuote] = useState<SwapQuotePayload | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const [preparedTx, setPreparedTx] = useState<{
    transactionBase64: string;
    lastValidBlockHeight?: number;
    inputAmount: number;
    outputAmount: number;
    createdAt: number;
  } | null>(null);
  const [swapState, setSwapState] = useState<{
    signature: string;
    confirmed: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!preparedTx) return;
    const timer = setTimeout(() => {
      setPreparedTx(null);
      setError("Prepared quote expired. Tap Prepare Swap again for a fresh quote.");
    }, 45_000);
    return () => clearTimeout(timer);
  }, [preparedTx]);

  useEffect(() => {
    if (!swapState || swapState.confirmed) return;
    let cancelled = false;
    let ticks = 0;
    const id = setInterval(() => {
      ticks += 1;
      if (ticks > 30) {
        clearInterval(id);
        return;
      }
      void pollSignatureStatusOnce(swapState.signature)
        .then((res) => {
          if (cancelled) return;
          if (res.err) {
            clearInterval(id);
            setSwapState(null);
            setError(`Onchain execution failed: ${res.err}`);
            void fetch("/api/swaps", {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ signature: swapState.signature }),
            }).catch(() => {});
          } else if (res.confirmed) {
            clearInterval(id);
            setSwapState({ signature: swapState.signature, confirmed: true });
            void fetch("/api/swaps", {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ signature: swapState.signature }),
            }).catch(() => {});
            onSwapSuccess?.();
          }
        })
        .catch(() => {});
    }, 4_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [onSwapSuccess, swapState]);

  const isBuyUnlocked =
    audit.verdict === "SAFE" ||
    (audit.verdict === "CAUTION" && cautionConfirmed) ||
    (audit.verdict === "AVOID" && avoidOverride);
  const isUnlocked = tradeMode === "buy" ? isBuyUnlocked : true;

  const isCounterSwitchable =
    audit.mint !== WSOL_MINT && audit.mint !== USDC_MINT;
  const effectiveCounterMint =
    audit.mint === WSOL_MINT
      ? USDC_MINT
      : audit.mint === USDC_MINT
      ? WSOL_MINT
      : counterMint;
  const counterDecimals = effectiveCounterMint === WSOL_MINT ? 9 : 6;
  const counterSymbol = effectiveCounterMint === WSOL_MINT ? "SOL" : "USDC";

  const isSell = tradeMode === "sell";
  const inputMint = isSell ? audit.mint : effectiveCounterMint;
  const outputMint = isSell ? effectiveCounterMint : audit.mint;
  const inputDecimals = isSell ? audit.decimals : counterDecimals;
  const outputDecimals = isSell ? counterDecimals : audit.decimals;
  const inputSymbol = isSell ? audit.symbol : counterSymbol;
  const outputSymbol = isSell ? counterSymbol : audit.symbol;

  const buyPresets =
    effectiveCounterMint === WSOL_MINT ? ["0.1", "0.5", "1"] : ["5", "25", "100"];

  const numAmount = Number(amount) || 0;
  const derivedRaw =
    exactRawAmount ?? decimalStringToRaw(amount, inputDecimals);

  const balanceCheck = evaluateSwapBalance({
    inputMint,
    outputMint,
    inputSymbol,
    inputDecimals,
    amountUi: numAmount,
    amountRaw: derivedRaw,
    holdings: activeHoldings,
  });

  const refreshWalletHoldings = useCallback(async () => {
    if (holdings === undefined && walletAddr) {
      try {
        const res = await fetch(`/api/wallet/${encodeURIComponent(walletAddr)}`, {
          cache: "no-store",
        });
        if (res.ok) {
          const w = (await res.json()) as WalletSummaryResponse;
          if (w?.holdings) {
            setFetchedHoldings({ wallet: walletAddr, items: w.holdings });
          }
        }
      } catch {
        // Non-fatal refresh error
      }
    }
    onSwapSuccess?.();
  }, [holdings, onSwapSuccess, walletAddr]);

  const applyFractionOfInputBalance = useCallback(
    (pct: 25 | 50 | 100) => {
      setPreparedTx(null);
      const zero = BigInt(0);
      const hundred = BigInt(100);
      if (inputMint === WSOL_MINT) {
        const maxRaw = BigInt(
          Math.max(0, Math.floor(balanceCheck.maxSpendableUi * 10 ** inputDecimals)),
        );
        const targetRaw = (maxRaw * BigInt(pct)) / hundred;
        if (targetRaw <= zero) {
          setExactRawAmount(null);
          setAmount("0");
          return;
        }
        const rawStr = targetRaw.toString();
        setExactRawAmount(rawStr);
        setAmount(formatRawAmountUi(rawStr, inputDecimals));
        return;
      }

      const holding = activeHoldings.find((h) => h.mint === inputMint);
      if (holding?.rawAmount) {
        try {
          const rawTotal = BigInt(holding.rawAmount);
          const targetRaw = (rawTotal * BigInt(pct)) / hundred;
          if (targetRaw <= zero) {
            setExactRawAmount(null);
            setAmount("0");
            return;
          }
          const rawStr = targetRaw.toString();
          setExactRawAmount(rawStr);
          setAmount(formatRawAmountUi(rawStr, inputDecimals));
          return;
        } catch {
          // Fall back to uiAmount
        }
      }

      if (balanceCheck.maxSpendableUi > 0) {
        const fracUi = (balanceCheck.maxSpendableUi * pct) / 100;
        const rawFromUi = decimalStringToRaw(String(fracUi), inputDecimals);
        setExactRawAmount(rawFromUi);
        setAmount(rawFromUi ? formatRawAmountUi(rawFromUi, inputDecimals) : String(fracUi));
      }
    },
    [activeHoldings, balanceCheck.maxSpendableUi, inputDecimals, inputMint],
  );

  const fetchQuote = useCallback(async () => {
    if (tradeMode === "wrap" || !isUnlocked || inputMint === outputMint) {
      setQuote(null);
      return;
    }
    if (!derivedRaw) {
      setQuote(null);
      return;
    }
    setQuoting(true);
    setError(null);
    try {
      const res = await fetch("/api/swap/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          inputMint,
          outputMint,
          amountRaw: derivedRaw,
          swapMode: "ExactIn",
          slippageBps,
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
  }, [derivedRaw, inputMint, isUnlocked, outputMint, slippageBps, tradeMode]);

  useEffect(() => {
    if (!isUnlocked || tradeMode === "wrap") return;
    const timer = setTimeout(() => {
      void fetchQuote();
    }, 320);
    return () => clearTimeout(timer);
  }, [fetchQuote, isUnlocked, tradeMode]);

  const handlePrepare = async () => {
    if (!connected || !publicKey || !quote || !isUnlocked || tradeMode === "wrap") return;
    if (balancesReady && !balanceCheck.sufficient) {
      setError(balanceCheck.reason || "Insufficient balance in connected wallet.");
      return;
    }
    const freshAmountRaw = exactRawAmount ?? decimalStringToRaw(amount, inputDecimals);
    if (!freshAmountRaw || freshAmountRaw === "0") return;

    setPreparing(true);
    setPreparedTx(null);
    setError(null);
    setSwapState(null);
    try {
      const freshQuoteRes = await fetch("/api/swap/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          inputMint,
          outputMint,
          amountRaw: freshAmountRaw,
          swapMode: "ExactIn",
          slippageBps,
        }),
      });
      const freshQuoteJson = (await freshQuoteRes.json()) as SwapQuotePayload & {
        error?: string;
      };
      if (!freshQuoteRes.ok || !freshQuoteJson.quote) {
        throw new Error(freshQuoteJson.error || "Could not refresh swap quote.");
      }
      setQuote(freshQuoteJson);

      const buildRes = await fetch("/api/swap/build", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "jupiter_swap",
          userPublicKey: publicKey.toBase58(),
          quoteResponse: freshQuoteJson.quote,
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

      const freshInHuman = Number(freshQuoteJson.quote.inAmount) / 10 ** inputDecimals;
      const freshOutHuman = Number(freshQuoteJson.quote.outAmount) / 10 ** outputDecimals;

      setPreparedTx({
        transactionBase64: buildJson.transactionBase64,
        lastValidBlockHeight: buildJson.lastValidBlockHeight,
        inputAmount: Number.isFinite(freshInHuman) ? freshInHuman : numAmount,
        outputAmount: Number.isFinite(freshOutHuman) ? freshOutHuman : 0,
        createdAt: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prepare swap.");
    } finally {
      setPreparing(false);
    }
  };

  const persistSwapReceipt = useCallback(
    (
      signature: string,
      status: "PENDING" | "CONFIRMED",
      txPayload: NonNullable<typeof preparedTx>
    ) => {
      if (!walletAddr) return;
      void fetch("/api/swaps", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          signature,
          walletAddress: walletAddr,
          side: isSell ? "sell" : "buy",
          source: "shield",
          inputMint,
          outputMint,
          inputSymbol,
          outputSymbol,
          inputAmount: txPayload.inputAmount,
          outputAmount: txPayload.outputAmount,
          inputUsd: null,
          slippageBps,
          status,
        }),
      }).catch(() => {});
    },
    [
      inputMint,
      inputSymbol,
      isSell,
      outputMint,
      outputSymbol,
      slippageBps,
      walletAddr,
    ]
  );

  const handleApproveInWallet = async () => {
    if (!connected || !publicKey || !preparedTx || !isUnlocked) return;
    const txPayload = preparedTx;
    setSwapping(true);
    setError(null);
    setSwapState(null);
    try {
      const result = await signAndSendBase64Transaction({
        transactionBase64: txPayload.transactionBase64,
        connection,
        sendTransaction,
        signTransaction,
        lastValidBlockHeight: txPayload.lastValidBlockHeight,
        walletName: wallet?.adapter.name ?? null,
        walletAddress: walletAddr,
        onSubmitted: (sig) => {
          setSwapState({ signature: sig, confirmed: false });
          persistSwapReceipt(sig, "PENDING", txPayload);
        },
      });
      setPreparedTx(null);
      setSwapState({ signature: result.signature, confirmed: result.confirmed });
      if (result.confirmed) {
        persistSwapReceipt(result.signature, "CONFIRMED", txPayload);
        void refreshWalletHoldings();
      }
    } catch (err) {
      setPreparedTx(null);
      setError(err instanceof Error ? err.message : "Swap failed.");
    } finally {
      setSwapping(false);
    }
  };

  const outHuman = quote
    ? Number(quote.quote.outAmount) / 10 ** outputDecimals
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
              {tradeMode === "wrap"
                ? "1:1 native SOL ↔ WSOL conversion"
                : tradeMode === "sell"
                ? `Exit ${audit.symbol} to ${counterSymbol} — always unlocked`
                : audit.verdict === "SAFE"
                ? "Shield passed — buy unlocked"
                : audit.verdict === "CAUTION"
                ? cautionConfirmed
                  ? "Caution acknowledged — buy unlocked"
                  : "Caution flags found — confirm to unlock buy"
                : avoidOverride
                ? "High-risk override active"
                : "Buy locked by SAPA Shield (Sell & Wrap open)"}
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
          {tradeMode === "wrap"
            ? "Wrap / Unwrap"
            : tradeMode === "sell"
            ? "Sell Ready"
            : isUnlocked
            ? "Step 2: Ready"
            : "Shield Gate"}
        </span>
      </div>

      {/* Mode Switcher: Buy / Sell / Wrap */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6] p-1">
        {(
          [
            ["buy", `Buy ${audit.symbol}`],
            ["sell", `Sell ${audit.symbol}`],
            ["wrap", "Wrap / Unwrap"],
          ] as const
        ).map(([modeKey, label]) => (
          <button
            key={modeKey}
            type="button"
            onClick={() => {
              if (modeKey === tradeMode) return;
              setTradeMode(modeKey);
              setPreparedTx(null);
              setQuote(null);
              setError(null);
              setExactRawAmount(null);
              if (modeKey === "buy") {
                setAmount(effectiveCounterMint === WSOL_MINT ? "0.25" : "25");
              } else if (modeKey === "sell") {
                const tokenHolding = activeHoldings.find((h) => h.mint === audit.mint);
                if (audit.mint === WSOL_MINT) {
                  setAmount("0.25");
                } else if (tokenHolding && tokenHolding.uiAmount > 0 && tokenHolding.uiAmount < 1 && tokenHolding.rawAmount) {
                  setExactRawAmount(tokenHolding.rawAmount);
                  setAmount(formatRawAmountUi(tokenHolding.rawAmount, audit.decimals));
                } else {
                  setAmount("1");
                }
              }
            }}
            className={cn(
              "cursor-pointer rounded-xl px-2 py-2 text-xs font-bold transition",
              tradeMode === modeKey
                ? "bg-[#1B4332] text-[#FBF9F4] shadow-sm"
                : "text-[#655F56] hover:text-[#181613]"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Shield Gate Prompts (Buy mode only) */}
      {tradeMode === "buy" && audit.verdict === "CAUTION" && !cautionConfirmed && (
        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[#9A5B13]/30 bg-[#F8ECD6]/70 p-3.5 text-xs text-[#181613]">
          <input
            type="checkbox"
            checked={cautionConfirmed}
            onChange={(e) => setCautionConfirmed(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[#1B4332]"
          />
          <span className="leading-relaxed">
            I reviewed the caution flags above (holder concentration, mint authority, or
            pool depth) and want to unlock <strong>Buy {audit.symbol}</strong>.
          </span>
        </label>
      )}

      {tradeMode === "buy" && audit.verdict === "AVOID" && !avoidOverride && (
        <div className="space-y-3 rounded-2xl border border-[#A62626]/30 bg-[#F7E2E0]/80 p-4">
          <div className="flex items-start gap-2.5 text-xs text-[#A62626]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">Buy is locked by SAPA Shield (Sell stays open)</p>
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
            Unlock Buy anyway (high risk)
          </button>
        </div>
      )}

      {tradeMode === "wrap" ? (
        <WsolWrapUnwrapCard embedded onSuccess={refreshWalletHoldings} />
      ) : (
        isUnlocked && (
          <div className="space-y-3">
            {/* You Pay Box */}
            <div className="rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#655F56]">
                  {isSell ? "You Sell" : "You Pay"}
                </span>
                <div className="flex items-center gap-2">
                  {connected && balancesReady && (
                    <button
                      type="button"
                      onClick={() => applyFractionOfInputBalance(100)}
                      className="font-mono-num cursor-pointer text-[11px] font-semibold text-[#655F56] hover:text-[#1B4332]"
                      title="Use max available balance"
                    >
                      Bal:{" "}
                      {balanceCheck.inputBalanceUi.toLocaleString("en-US", {
                        maximumFractionDigits: inputDecimals <= 2 ? 2 : 4,
                      })}{" "}
                      {inputSymbol}
                      {balanceCheck.maxSpendableUi > 0 && (
                        <span className="ml-1 font-bold text-[#1B4332]">· Max</span>
                      )}
                    </button>
                  )}
                  {!isSell && isCounterSwitchable && (
                    <div className="inline-flex rounded-full bg-[#EAE2D3] p-0.5 text-[11px] font-bold">
                      {[
                        [USDC_MINT, "USDC"],
                        [WSOL_MINT, "SOL"],
                      ].map(([mint, label]) => (
                        <button
                          key={mint}
                          type="button"
                          onClick={() => {
                            setPreparedTx(null);
                            setExactRawAmount(null);
                            setCounterMint(mint);
                            setAmount(mint === WSOL_MINT ? "0.25" : "25");
                          }}
                          className={cn(
                            "cursor-pointer rounded-full px-3 py-1 transition",
                            effectiveCounterMint === mint
                              ? "bg-[#1B4332] text-[#FBF9F4]"
                              : "text-[#655F56]"
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-2.5 flex items-center gap-2">
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={amount}
                  onChange={(e) => {
                    setPreparedTx(null);
                    setExactRawAmount(null);
                    setAmount(e.target.value);
                  }}
                  className="sapa-input font-mono-num w-full bg-[#FBF9F4] px-3.5 py-2 text-base font-extrabold"
                />
                <span className="font-mono-num shrink-0 text-xs font-bold text-[#181613]">
                  {inputSymbol}
                </span>
              </div>

              <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                {isSell
                  ? ([25, 50, 100] as const).map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        disabled={!connected || !balancesReady || balanceCheck.maxSpendableUi <= 0}
                        onClick={() => applyFractionOfInputBalance(pct)}
                        className="font-mono-num cursor-pointer rounded-full border border-[#E5DEC9] bg-[#FBF9F4] py-1.5 text-[11px] font-bold text-[#655F56] transition hover:border-[#1B4332] hover:text-[#181613] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {pct === 100 ? "100% Max" : `${pct}%`}
                      </button>
                    ))
                  : buyPresets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setPreparedTx(null);
                          setExactRawAmount(null);
                          setAmount(preset);
                        }}
                        className={cn(
                          "font-mono-num cursor-pointer rounded-full border py-1.5 text-[11px] font-bold transition",
                          amount === preset
                            ? "border-[#1B4332] bg-[#E3F1E9] text-[#1B4332]"
                            : "border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56] hover:text-[#181613]"
                        )}
                      >
                        {counterSymbol === "USDC" ? `$${preset}` : `${preset} SOL`}
                      </button>
                    ))}
              </div>
            </div>

            {/* Receive Box */}
            <div className="rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[#655F56]">
                <span>You Receive</span>
                <div className="flex items-center gap-2">
                  {quoting && (
                    <span className="inline-flex items-center gap-1 normal-case text-[#1B4332]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Quoting...
                    </span>
                  )}
                  {isSell && isCounterSwitchable && (
                    <div className="inline-flex rounded-full bg-[#EAE2D3] p-0.5 text-[11px] font-bold normal-case">
                      {[
                        [USDC_MINT, "USDC"],
                        [WSOL_MINT, "SOL"],
                      ].map(([mint, label]) => (
                        <button
                          key={mint}
                          type="button"
                          onClick={() => {
                            setPreparedTx(null);
                            setCounterMint(mint);
                          }}
                          className={cn(
                            "cursor-pointer rounded-full px-3 py-1 transition",
                            effectiveCounterMint === mint
                              ? "bg-[#1B4332] text-[#FBF9F4]"
                              : "text-[#655F56]"
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <p className="font-display font-mono-num mt-1.5 text-xl font-extrabold text-[#1B4332]">
                {outHuman !== null
                  ? `${outHuman.toLocaleString("en-US", {
                      maximumFractionDigits: 6,
                    })} ${outputSymbol}`
                  : "—"}
              </p>
              <div className="mt-2 space-y-1.5 border-t border-[#E5DEC9]/70 pt-2.5 text-[11px] text-[#655F56]">
                <SlippageControl
                  valueBps={slippageBps}
                  onChangeBps={(next) => {
                    setPreparedTx(null);
                    setSlippageBps(next);
                  }}
                  disabled={preparing || swapping}
                />
                {quote && (
                  <div className="flex items-center justify-between">
                    <span>Price impact</span>
                    <span className="font-mono-num font-bold text-[#181613]">
                      {Number(quote.quote.priceImpactPct || 0).toFixed(2)}%
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span>Est. network + priority fee</span>
                  <span className="font-mono-num font-semibold text-[#181613]">
                    ~0.0005 SOL (max 0.001)
                  </span>
                </div>
                {outputMint !== WSOL_MINT &&
                  !activeHoldings.some((h) => h.mint === outputMint && h.uiAmount > 0) && (
                    <div className="flex items-center justify-between">
                      <span>New token account rent</span>
                      <span className="font-mono-num font-semibold text-[#181613]">
                        ~0.0021 SOL (one-time)
                      </span>
                    </div>
                  )}
              </div>
            </div>

            {connected && balancesReady && numAmount > 0 && !balanceCheck.sufficient && balanceCheck.reason && (
              <p className="rounded-2xl bg-[#F8ECD6] px-3.5 py-2.5 text-xs font-medium text-[#9A5B13]">
                {balanceCheck.reason}
              </p>
            )}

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

            {swapState && (
              <a
                href={`https://solscan.io/tx/${swapState.signature}`}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-2xl px-4 py-3 text-xs font-bold",
                  swapState.confirmed
                    ? "bg-[#E3F1E9] text-[#156141]"
                    : "bg-[#F8ECD6] text-[#9A5B13]"
                )}
              >
                {!swapState.confirmed && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {swapState.confirmed
                  ? "SAPA Swap confirmed on Solscan"
                  : "Submitted — confirming in background · View on Solscan"}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}

            {preparedTx && (
              <div className="rounded-2xl border border-[#1B4332]/25 bg-[#E3F1E9] px-3.5 py-2.5 text-xs text-[#156141]">
                Transaction ready — tap <strong>Approve in Wallet</strong> to open your wallet
                confirmation.
              </div>
            )}

            {preparedTx ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleApproveInWallet}
                  disabled={swapping}
                  className="sapa-btn-primary flex-1 px-5 py-3 text-sm disabled:opacity-50"
                >
                  {swapping ? "Confirming on Solana..." : "Approve in Wallet"}
                </button>
                <button
                  type="button"
                  onClick={() => setPreparedTx(null)}
                  disabled={swapping}
                  className="sapa-btn-secondary min-h-[44px] px-4 py-3 text-xs disabled:opacity-50"
                >
                  Edit
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handlePrepare}
                disabled={
                  !connected ||
                  loadingBalances ||
                  !balancesReady ||
                  !balanceCheck.sufficient ||
                  preparing ||
                  swapping ||
                  quoting ||
                  !quote
                }
                className="sapa-btn-primary w-full px-5 py-3 text-sm disabled:opacity-50"
              >
                {!connected
                  ? "Connect Wallet to Swap"
                  : loadingBalances || !balancesReady
                  ? "Checking Balance..."
                  : !balanceCheck.sufficient && numAmount > 0
                  ? "Insufficient Balance"
                  : preparing
                  ? "Preparing Swap..."
                  : `Prepare ${isSell ? "Sell" : "Buy"} ${amount} ${inputSymbol} → ${outputSymbol}`}
              </button>
            )}
          </div>
        )
      )}
    </div>
  );
}
