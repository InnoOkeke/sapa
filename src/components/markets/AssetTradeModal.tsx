"use client";

import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { ArrowDownUp, ExternalLink, Loader2, X } from "lucide-react";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import {
  SlippageControl,
  readSavedSlippageBps,
} from "@/components/swap/SlippageControl";
import { USDC_MINT, WSOL_MINT, evaluateSwapBalance } from "@/lib/balance-check";
import {
  pollSignatureStatusOnce,
  signAndSendBase64Transaction,
} from "@/lib/client-solana";
import { formatFiat } from "@/lib/currencies";
import type { MultiFiatRates, WalletHolding, WalletSummaryResponse } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface TradeAssetTarget {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  decimals: number;
  priceUsd: number | null;
  kindLabel: string;
}

interface SwapQuotePayload {
  quote: {
    inAmount: string;
    outAmount: string;
    priceImpactPct: string;
  };
  liquidity: {
    warning: string | null;
    isLowLiquidity: boolean;
  };
}

function AssetTradeDialogInner({
  asset,
  initialSide,
  heldHolding,
  holdings,
  rates,
  onClose,
  onSuccess,
}: {
  asset: TradeAssetTarget;
  initialSide: "buy" | "sell";
  heldHolding: WalletHolding | null;
  holdings?: WalletHolding[];
  rates: MultiFiatRates | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { connection } = useConnection();
  const { publicKey, connected, wallet, sendTransaction, signTransaction } = useWallet();
  const { currency } = useCurrency();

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
        // Balance check falls back cleanly to server validation if wallet fetch fails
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

  const effectiveHeld =
    heldHolding ??
    (activeHoldings.find((h) => h.mint === asset.mint && h.uiAmount > 0) || null);

  const canSell = Boolean(effectiveHeld && effectiveHeld.uiAmount > 0);
  const [side, setSide] = useState<"buy" | "sell">(
    initialSide === "sell" && canSell ? "sell" : "buy"
  );
  const [railMint, setRailMint] = useState<string>(USDC_MINT);
  const [amount, setAmount] = useState<string>(() => {
    if (initialSide === "sell" && heldHolding && heldHolding.uiAmount > 0) {
      return String(heldHolding.uiAmount);
    }
    return "25";
  });
  const [sellMaxRaw, setSellMaxRaw] = useState<string | null>(() =>
    initialSide === "sell" && heldHolding && heldHolding.uiAmount > 0
      ? heldHolding.rawAmount
      : null
  );

  const [slippageBps, setSlippageBps] = useState<number>(() => readSavedSlippageBps());
  const [quote, setQuote] = useState<SwapQuotePayload | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [preparedTx, setPreparedTx] = useState<{
    transactionBase64: string;
    lastValidBlockHeight?: number;
    inputAmount: number;
    outputAmount: number;
    inputUsd: number | null;
    outHuman: number | null;
    createdAt: number;
  } | null>(null);
  const [txState, setTxState] = useState<{
    signature: string;
    confirmed: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!preparedTx) return;
    const timer = setTimeout(() => {
      setPreparedTx(null);
      setError("Prepared quote expired. Tap Prepare again for a fresh quote.");
    }, 45_000);
    return () => clearTimeout(timer);
  }, [preparedTx]);

  useEffect(() => {
    if (!txState || txState.confirmed) return;
    let cancelled = false;
    let ticks = 0;
    const id = setInterval(() => {
      ticks += 1;
      if (ticks > 30) {
        clearInterval(id);
        return;
      }
      void pollSignatureStatusOnce(txState.signature)
        .then((res) => {
          if (cancelled) return;
          if (res.err) {
            clearInterval(id);
            setTxState(null);
            setError(`Onchain execution failed: ${res.err}`);
            void fetch("/api/swaps", {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ signature: txState.signature }),
            }).catch(() => {});
          } else if (res.confirmed) {
            clearInterval(id);
            setTxState({ signature: txState.signature, confirmed: true });
            void fetch("/api/swaps", {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ signature: txState.signature }),
            }).catch(() => {});
            onSuccess();
          }
        })
        .catch(() => {});
    }, 4_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [onSuccess, txState]);

  const railDecimals = railMint === WSOL_MINT ? 9 : 6;
  const railSymbol = railMint === WSOL_MINT ? "SOL" : "USDC";
  const assetDecimals = effectiveHeld?.decimals ?? asset.decimals ?? 8;

  const computeAmountRaw = useCallback((): string | null => {
    if (side === "sell" && sellMaxRaw) {
      return sellMaxRaw;
    }
    const val = Number(amount);
    if (!Number.isFinite(val) || val <= 0) return null;
    const dec = side === "buy" ? railDecimals : assetDecimals;
    const raw = Math.floor(val * 10 ** dec);
    if (!Number.isFinite(raw) || raw <= 0) return null;
    if (side === "sell" && effectiveHeld?.rawAmount) {
      const heldBig = BigInt(effectiveHeld.rawAmount);
      const rawBig = BigInt(raw);
      return (rawBig > heldBig ? heldBig : rawBig).toString();
    }
    return String(raw);
  }, [amount, assetDecimals, effectiveHeld, railDecimals, sellMaxRaw, side]);

  const fetchQuote = useCallback(async () => {
    const amountRaw = computeAmountRaw();
    if (!amountRaw || (side === "sell" && !canSell)) {
      setQuote(null);
      return;
    }
    setQuoting(true);
    setError(null);
    try {
      const inputMint = side === "buy" ? railMint : asset.mint;
      const outputMint = side === "buy" ? asset.mint : railMint;
      const res = await fetch("/api/swap/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          inputMint,
          outputMint,
          amountRaw,
          swapMode: "ExactIn",
          slippageBps,
        }),
      });
      const json = (await res.json()) as SwapQuotePayload & { error?: string };
      if (!res.ok) throw new Error(json.error || "Quote failed.");
      setQuote(json);
    } catch (err) {
      setQuote(null);
      setError(err instanceof Error ? err.message : "Could not fetch swap quote.");
    } finally {
      setQuoting(false);
    }
  }, [asset.mint, canSell, computeAmountRaw, railMint, side, slippageBps]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchQuote();
    }, 280);
    return () => clearTimeout(timer);
  }, [fetchQuote]);

  const numAmount = Number(amount) || 0;
  const amountRaw = computeAmountRaw();
  const balanceCheck = evaluateSwapBalance({
    inputMint: side === "buy" ? railMint : asset.mint,
    outputMint: side === "buy" ? asset.mint : railMint,
    inputSymbol: side === "buy" ? railSymbol : asset.symbol,
    inputDecimals: side === "buy" ? railDecimals : assetDecimals,
    amountUi: numAmount,
    amountRaw,
    holdings: activeHoldings,
  });

  const handlePrepare = async () => {
    if (!connected || !publicKey || !quote) return;
    if (balancesReady && !balanceCheck.sufficient) {
      setError(balanceCheck.reason || "Insufficient balance in connected wallet.");
      return;
    }
    const freshAmountRaw = computeAmountRaw();
    if (!freshAmountRaw) return;

    setPreparing(true);
    setPreparedTx(null);
    setError(null);
    setTxState(null);
    try {
      const inputMint = side === "buy" ? railMint : asset.mint;
      const outputMint = side === "buy" ? asset.mint : railMint;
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
        throw new Error(buildJson.error || "Could not build transaction.");
      }

      const freshInDecimals = side === "buy" ? railDecimals : assetDecimals;
      const freshOutDecimals = side === "buy" ? assetDecimals : railDecimals;
      const freshInHuman = Number(freshQuoteJson.quote.inAmount) / 10 ** freshInDecimals;
      const freshOutHuman =
        Number(freshQuoteJson.quote.outAmount) / 10 ** freshOutDecimals;
      const approxUsd =
        side === "buy"
          ? railMint === WSOL_MINT
            ? freshInHuman * (rates?.solUsd ?? 0)
            : freshInHuman * (rates?.usdcUsd ?? 1)
          : freshInHuman * (asset.priceUsd ?? effectiveHeld?.priceUsd ?? 0);

      setPreparedTx({
        transactionBase64: buildJson.transactionBase64,
        lastValidBlockHeight: buildJson.lastValidBlockHeight,
        inputAmount: Number.isFinite(freshInHuman) ? freshInHuman : numAmount,
        outputAmount: Number.isFinite(freshOutHuman) ? freshOutHuman : 0,
        inputUsd: approxUsd > 0 && Number.isFinite(approxUsd) ? approxUsd : null,
        outHuman: Number.isFinite(freshOutHuman) ? freshOutHuman : null,
        createdAt: Date.now(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prepare transaction.");
    } finally {
      setPreparing(false);
    }
  };

  const persistReceipt = useCallback(
    (
      signature: string,
      status: "PENDING" | "CONFIRMED",
      txPayload: NonNullable<typeof preparedTx>
    ) => {
      if (!walletAddr) return;
      const inputMint = side === "buy" ? railMint : asset.mint;
      const outputMint = side === "buy" ? asset.mint : railMint;
      const inputSymbol = side === "buy" ? railSymbol : asset.symbol;
      const outputSymbol = side === "buy" ? asset.symbol : railSymbol;

      void fetch("/api/swaps", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          signature,
          walletAddress: walletAddr,
          side,
          source: "markets",
          inputMint,
          outputMint,
          inputSymbol,
          outputSymbol,
          inputAmount: txPayload.inputAmount,
          outputAmount: txPayload.outputAmount,
          inputUsd: txPayload.inputUsd,
          slippageBps,
          status,
        }),
      }).catch(() => {});
    },
    [asset.mint, asset.symbol, railMint, railSymbol, side, slippageBps, walletAddr]
  );

  const handleApproveInWallet = async () => {
    if (!connected || !publicKey || !preparedTx) return;
    const txPayload = preparedTx;
    setSubmitting(true);
    setError(null);
    setTxState(null);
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
          setTxState({ signature: sig, confirmed: false });
          persistReceipt(sig, "PENDING", txPayload);
        },
      });
      setPreparedTx(null);
      setTxState({ signature: result.signature, confirmed: result.confirmed });
      if (result.confirmed) {
        persistReceipt(result.signature, "CONFIRMED", txPayload);
        if (holdings === undefined && walletAddr) {
          fetch(`/api/wallet/${encodeURIComponent(walletAddr)}`, { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((w: WalletSummaryResponse | null) => {
              if (w?.holdings) setFetchedHoldings({ wallet: walletAddr, items: w.holdings });
            })
            .catch(() => {});
        }
        onSuccess();
      }
    } catch (err) {
      setPreparedTx(null);
      setError(err instanceof Error ? err.message : "Transaction failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const switchSide = (nextSide: "buy" | "sell") => {
    if (nextSide === "sell" && !canSell) return;
    setSide(nextSide);
    setPreparedTx(null);
    setQuote(null);
    setError(null);
    setTxState(null);
    if (nextSide === "buy") {
      setSellMaxRaw(null);
      setAmount(railMint === WSOL_MINT ? "0.25" : "25");
    } else if (effectiveHeld) {
      setSellMaxRaw(effectiveHeld.rawAmount);
      setAmount(String(effectiveHeld.uiAmount));
    }
  };

  const fx = rates?.usdToFiat[currency] ?? 1;
  const inputUsd =
    side === "buy"
      ? railMint === WSOL_MINT
        ? numAmount * (rates?.solUsd ?? 0)
        : numAmount * (rates?.usdcUsd ?? 1)
      : numAmount * (asset.priceUsd ?? effectiveHeld?.priceUsd ?? 0);

  const outDecimals = side === "buy" ? assetDecimals : railDecimals;
  const outSymbol = side === "buy" ? asset.symbol : railSymbol;
  const outHuman = quote ? Number(quote.quote.outAmount) / 10 ** outDecimals : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#181613]/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${side === "buy" ? "Buy" : "Sell"} ${asset.symbol}`}
        className="sapa-card w-full max-w-md rounded-b-none rounded-t-3xl p-5 shadow-2xl sm:rounded-3xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {asset.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={asset.imageUrl}
                alt={asset.symbol}
                className="h-11 w-11 shrink-0 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] object-cover"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-xs font-extrabold text-[#181613]">
                {asset.symbol.slice(0, 3)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display truncate text-lg font-extrabold text-[#181613]">
                  {asset.symbol}
                </h2>
                <span className="rounded-full bg-[#E3F1E9] px-2 py-0.5 text-[10px] font-bold text-[#1B4332]">
                  {asset.kindLabel}
                </span>
              </div>
              <p className="truncate text-xs text-[#655F56]">{asset.name}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close trade dialog"
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#E5DEC9] bg-[#F4EFE6] text-[#655F56] transition hover:text-[#181613]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Buy / Sell Segmented Toggle */}
        {canSell && (
          <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] p-1">
            <button
              type="button"
              onClick={() => switchSide("buy")}
              className={cn(
                "min-h-[38px] cursor-pointer rounded-full text-xs font-bold transition",
                side === "buy"
                  ? "bg-[#1B4332] text-[#FBF9F4] shadow-xs"
                  : "text-[#655F56] hover:text-[#181613]"
              )}
            >
              Buy {asset.symbol}
            </button>
            <button
              type="button"
              onClick={() => switchSide("sell")}
              className={cn(
                "min-h-[38px] cursor-pointer rounded-full text-xs font-bold transition",
                side === "sell"
                  ? "bg-[#C84B31] text-[#FBF9F4] shadow-xs"
                  : "text-[#655F56] hover:text-[#181613]"
              )}
            >
              Sell {asset.symbol}
            </button>
          </div>
        )}

        <div className="mt-4 space-y-3">
          {/* Pay / Sell Input Box */}
          <div className="rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#655F56]">
                {side === "buy" ? "You Pay" : "You Sell"}
              </span>

              {side === "buy" ? (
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
                        maximumFractionDigits: railMint === WSOL_MINT ? 4 : 2,
                      })}{" "}
                      {railSymbol}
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
                          setRailMint(mint);
                          setAmount(mint === WSOL_MINT ? "0.25" : "25");
                        }}
                        className={cn(
                          "cursor-pointer rounded-full px-3 py-1 transition",
                          railMint === mint
                            ? "bg-[#1B4332] text-[#FBF9F4]"
                            : "text-[#655F56]"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                effectiveHeld && (
                  <span className="font-mono-num text-[11px] font-semibold text-[#655F56]">
                    Balance:{" "}
                    {effectiveHeld.uiAmount.toLocaleString("en-US", {
                      maximumFractionDigits: 5,
                    })}{" "}
                    {asset.symbol}
                  </span>
                )
              )}
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              <input
                type="number"
                step="any"
                min="0"
                value={amount}
                onChange={(e) => {
                  setPreparedTx(null);
                  setSellMaxRaw(null);
                  setAmount(e.target.value);
                }}
                className="sapa-input font-mono-num w-full bg-[#FBF9F4] px-3.5 py-2 text-base font-extrabold"
              />
              <span className="font-mono-num shrink-0 text-xs font-bold text-[#181613]">
                {side === "buy" ? railSymbol : asset.symbol}
              </span>
            </div>

            {inputUsd > 0 && (
              <p className="font-mono-num mt-1.5 text-[11px] text-[#655F56]">
                ≈ {formatFiat(inputUsd * fx, currency)}
              </p>
            )}

            {/* Presets */}
            {side === "buy" ? (
              <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                {(railMint === WSOL_MINT ? ["0.1", "0.5", "1"] : ["10", "25", "100"]).map(
                  (preset) => (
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
                      {railSymbol === "USDC" ? `$${preset}` : `${preset} SOL`}
                    </button>
                  )
                )}
              </div>
            ) : (
              effectiveHeld && (
                <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ["25%", 0.25, false],
                      ["50%", 0.5, false],
                      ["Max", 1, true],
                    ] as const
                  ).map(([label, ratio, isMax]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        setPreparedTx(null);
                        if (isMax) {
                          setSellMaxRaw(effectiveHeld.rawAmount);
                          setAmount(String(effectiveHeld.uiAmount));
                        } else {
                          setSellMaxRaw(null);
                          setAmount(
                            Number((effectiveHeld.uiAmount * ratio).toFixed(6)).toString()
                          );
                        }
                      }}
                      className="font-mono-num cursor-pointer rounded-full border border-[#E5DEC9] bg-[#FBF9F4] py-1.5 text-[11px] font-bold text-[#181613] transition hover:border-[#1B4332]"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )
            )}
          </div>

          {/* Receive Box */}
          <div className="rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4] p-3.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wide text-[#655F56]">
              <span>You Receive</span>
              {side === "sell" ? (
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
                        setRailMint(mint);
                      }}
                      className={cn(
                        "cursor-pointer rounded-full px-2.5 py-0.5 transition",
                        railMint === mint
                          ? "bg-[#1B4332] text-[#FBF9F4]"
                          : "text-[#655F56]"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : (
                quoting && (
                  <span className="inline-flex items-center gap-1 normal-case text-[#1B4332]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Quoting...
                  </span>
                )
              )}
            </div>

            <div className="mt-1.5 flex items-center justify-between gap-2">
              <p className="font-display font-mono-num text-xl font-extrabold text-[#1B4332]">
                {outHuman !== null
                  ? `${outHuman.toLocaleString("en-US", {
                      maximumFractionDigits: 6,
                    })} ${outSymbol}`
                  : "—"}
              </p>
              {quoting && side === "sell" && (
                <Loader2 className="h-4 w-4 animate-spin text-[#1B4332]" />
              )}
            </div>

            <div className="mt-2 space-y-1.5 border-t border-[#E5DEC9]/70 pt-2.5 text-[11px] text-[#655F56]">
              <SlippageControl
                valueBps={slippageBps}
                onChangeBps={(next) => {
                  setPreparedTx(null);
                  setSlippageBps(next);
                }}
                disabled={preparing || submitting}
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
              {side === "buy" && !effectiveHeld && (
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

          {txState && (
            <a
              href={`https://solscan.io/tx/${txState.signature}`}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-2xl px-4 py-3 text-xs font-bold",
                txState.confirmed
                  ? "bg-[#E3F1E9] text-[#156141]"
                  : "bg-[#F8ECD6] text-[#9A5B13]"
              )}
            >
              {!txState.confirmed && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {txState.confirmed
                ? "Confirmed on Solscan"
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
                disabled={submitting}
                className={cn(
                  "flex-1 px-5 py-3 text-sm disabled:opacity-50",
                  side === "sell"
                    ? "inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#C84B31] font-semibold text-[#FBF9F4] transition hover:bg-[#AE3F28]"
                    : "sapa-btn-primary"
                )}
              >
                <ArrowDownUp className="h-4 w-4" />
                {submitting ? "Confirming on Solana..." : "Approve in Wallet"}
              </button>
              <button
                type="button"
                onClick={() => setPreparedTx(null)}
                disabled={submitting}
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
                submitting ||
                quoting ||
                !quote
              }
              className={cn(
                "w-full px-5 py-3 text-sm disabled:opacity-50",
                side === "sell"
                  ? "inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#C84B31] font-semibold text-[#FBF9F4] transition hover:bg-[#AE3F28]"
                  : "sapa-btn-primary"
              )}
            >
              <ArrowDownUp className="h-4 w-4" />
              {!connected
                ? "Connect Wallet to Swap"
                : loadingBalances || !balancesReady
                ? "Checking Balance..."
                : !balanceCheck.sufficient && numAmount > 0
                ? "Insufficient Balance"
                : preparing
                ? "Preparing Transaction..."
                : side === "buy"
                ? `Prepare Buy ${asset.symbol}`
                : `Prepare Sell ${asset.symbol} for ${railSymbol}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Direct Jupiter Mainnet Buy & conditional Sell modal for CoinGecko-verified Stocks & Commodities.
 */
export function AssetTradeModal(props: {
  asset: TradeAssetTarget | null;
  initialSide: "buy" | "sell";
  heldHolding: WalletHolding | null;
  holdings?: WalletHolding[];
  rates: MultiFiatRates | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  if (!props.asset) return null;
  return (
    <AssetTradeDialogInner
      key={`${props.asset.mint}-${props.initialSide}`}
      asset={props.asset}
      initialSide={props.initialSide}
      heldHolding={props.heldHolding}
      holdings={props.holdings}
      rates={props.rates}
      onClose={props.onClose}
      onSuccess={props.onSuccess}
    />
  );
}
