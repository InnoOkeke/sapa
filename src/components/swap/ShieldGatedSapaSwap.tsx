"use client";

import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { ExternalLink, Loader2, Lock, ShieldAlert, Unlock } from "lucide-react";
import { USDC_MINT, WSOL_MINT, evaluateSwapBalance } from "@/lib/balance-check";
import { signAndSendBase64Transaction } from "@/lib/client-solana";
import type { TokenShieldReport, WalletHolding, WalletSummaryResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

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
  const { publicKey, connected, sendTransaction, signTransaction } = useWallet();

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

  const activeHoldings =
    holdings !== undefined
      ? holdings
      : fetchedHoldings?.wallet === walletAddr
      ? fetchedHoldings.items
      : [];

  const balancesReady =
    !walletAddr ||
    holdings !== undefined ||
    fetchedHoldings?.wallet === walletAddr;
  const loadingBalances = Boolean(walletAddr && !balancesReady && fetchingBalances);

  const [cautionConfirmed, setCautionConfirmed] = useState(false);
  const [avoidOverride, setAvoidOverride] = useState(false);

  const [payMint, setPayMint] = useState<string>(USDC_MINT);
  const [amount, setAmount] = useState("10");
  const [quote, setQuote] = useState<SwapQuotePayload | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const [preparedTx, setPreparedTx] = useState<{
    transactionBase64: string;
    lastValidBlockHeight?: number;
    createdAt: number;
  } | null>(null);
  const [swapSig, setSwapSig] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!preparedTx) return;
    const timer = setTimeout(() => {
      setPreparedTx(null);
      setError("Prepared quote expired. Tap Prepare Swap again for a fresh quote.");
    }, 45_000);
    return () => clearTimeout(timer);
  }, [preparedTx]);

  const isUnlocked =
    audit.verdict === "SAFE" ||
    (audit.verdict === "CAUTION" && cautionConfirmed) ||
    (audit.verdict === "AVOID" && avoidOverride);

  const payDecimals = payMint === WSOL_MINT ? 9 : 6;
  const paySymbol = payMint === WSOL_MINT ? "SOL" : "USDC";
  const presets = payMint === WSOL_MINT ? ["0.1", "0.5", "1"] : ["5", "25", "100"];

  const numAmount = Number(amount) || 0;
  const amountRaw =
    Number.isFinite(numAmount) && numAmount > 0
      ? String(Math.floor(numAmount * 10 ** payDecimals))
      : null;

  const balanceCheck = evaluateSwapBalance({
    inputMint: payMint,
    outputMint: audit.mint,
    inputSymbol: paySymbol,
    inputDecimals: payDecimals,
    amountUi: numAmount,
    amountRaw,
    holdings: activeHoldings,
  });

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

  const handlePrepare = async () => {
    if (!connected || !publicKey || !quote || !isUnlocked) return;
    if (balancesReady && !balanceCheck.sufficient) {
      setError(balanceCheck.reason || "Insufficient balance in connected wallet.");
      return;
    }
    const val = Number(amount);
    if (!Number.isFinite(val) || val <= 0) return;
    const freshAmountRaw = String(Math.floor(val * 10 ** payDecimals));
    if (freshAmountRaw === "0") return;

    setPreparing(true);
    setPreparedTx(null);
    setError(null);
    setSwapSig(null);
    try {
      const freshQuoteRes = await fetch("/api/swap/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          inputMint: payMint,
          outputMint: audit.mint,
          amountRaw: freshAmountRaw,
          swapMode: "ExactIn",
          slippageBps: 100,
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

      setPreparedTx({
        transactionBase64: buildJson.transactionBase64,
        lastValidBlockHeight: buildJson.lastValidBlockHeight,
        createdAt: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prepare swap.");
    } finally {
      setPreparing(false);
    }
  };

  const handleApproveInWallet = async () => {
    if (!connected || !publicKey || !preparedTx || !isUnlocked) return;
    const txPayload = preparedTx;
    setSwapping(true);
    setError(null);
    setSwapSig(null);
    try {
      const sig = await signAndSendBase64Transaction({
        transactionBase64: txPayload.transactionBase64,
        connection,
        sendTransaction,
        signTransaction,
        lastValidBlockHeight: txPayload.lastValidBlockHeight,
      });
      setPreparedTx(null);
      setSwapSig(sig);
      if (holdings === undefined && walletAddr) {
        fetch(`/api/wallet/${encodeURIComponent(walletAddr)}`, { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((w: WalletSummaryResponse | null) => {
            if (w?.holdings) setFetchedHoldings({ wallet: walletAddr, items: w.holdings });
          })
          .catch(() => {});
      }
      onSwapSuccess?.();
    } catch (err) {
      setPreparedTx(null);
      setError(err instanceof Error ? err.message : "Swap failed.");
    } finally {
      setSwapping(false);
    }
  };

  if (audit.mint === WSOL_MINT) {
    return (
      <div className="sapa-card p-5 text-xs text-[#655F56]">
        Native SOL check complete. Search any SPL token to open SAPA Swap.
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
              <div className="flex items-center gap-2">
                {connected && balancesReady && (
                  <button
                    type="button"
                    onClick={() => {
                      if (balanceCheck.maxSpendableUi > 0) {
                        setPreparedTx(null);
                        setAmount(String(balanceCheck.maxSpendableUi));
                      }
                    }}
                    className="font-mono-num cursor-pointer text-[11px] font-semibold text-[#655F56] hover:text-[#1B4332]"
                    title="Use max available balance after fee reserve"
                  >
                    Bal:{" "}
                    {balanceCheck.inputBalanceUi.toLocaleString("en-US", {
                      maximumFractionDigits: payMint === WSOL_MINT ? 4 : 2,
                    })}{" "}
                    {paySymbol}
                    {balanceCheck.maxSpendableUi > 0 && (
                      <span className="ml-1 font-bold text-[#1B4332]">· Max</span>
                    )}
                  </button>
                )}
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
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              <input
                type="number"
                step="any"
                min="0"
                value={amount}
                onChange={(e) => {
                  setPreparedTx(null);
                  setAmount(e.target.value);
                }}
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
                  onClick={() => {
                    setPreparedTx(null);
                    setAmount(preset);
                  }}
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
                : `Prepare Swap ${amount} ${paySymbol} → ${audit.symbol}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
