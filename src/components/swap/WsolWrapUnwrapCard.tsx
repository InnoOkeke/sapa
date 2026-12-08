"use client";

import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { ArrowDownUp, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { signAndSendBase64Transaction } from "@/lib/client-solana";
import {
  buildUnwrapWsolTxInBrowser,
  buildWrapSolTxInBrowser,
  getWsolAccountStateInBrowser,
  type WsolAccountState,
} from "@/lib/client-wallet-hygiene";
import { cn } from "@/lib/utils";
import { computeWrapSolPlan } from "@/lib/wallet-hygiene";

interface WsolWrapUnwrapCardProps {
  embedded?: boolean;
  onSuccess?: () => void | Promise<void>;
}

const WRAP_PRESETS = ["0.1", "0.5", "1"] as const;

export function WsolWrapUnwrapCard({
  embedded = false,
  onSuccess,
}: WsolWrapUnwrapCardProps) {
  const { connection } = useConnection();
  const { publicKey, wallet, sendTransaction, signTransaction } = useWallet();
  const walletAddress = publicKey?.toBase58() ?? null;

  const [mode, setMode] = useState<"wrap" | "unwrap">("wrap");
  const [amount, setAmount] = useState("0.1");
  const [state, setState] = useState<WsolAccountState | null>(null);
  const [loadingState, setLoadingState] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txResult, setTxResult] = useState<{
    signature: string;
    confirmed: boolean;
    action: "wrap" | "unwrap";
    amountSol: number;
  } | null>(null);

  const loadState = useCallback(async (addr: string) => {
    setLoadingState(true);
    try {
      const next = await getWsolAccountStateInBrowser(addr);
      setState(next);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load SOL/WSOL balances.",
      );
    } finally {
      setLoadingState(false);
    }
  }, []);

  useEffect(() => {
    if (!walletAddress) {
      Promise.resolve().then(() => {
        setState(null);
        setTxResult(null);
        setError(null);
      });
      return;
    }

    let cancelled = false;
    Promise.resolve().then(async () => {
      if (cancelled) return;
      await loadState(walletAddress);
    });
    return () => {
      cancelled = true;
    };
  }, [walletAddress, loadState]);

  const plan = computeWrapSolPlan({
    amountSol: amount,
    nativeSolBalance: state?.nativeSolBalance ?? 0,
    hasExistingWsolAta: state?.hasWsolAta ?? false,
  });

  async function handleWrap() {
    if (!walletAddress || !plan.valid) return;
    setSubmitting(true);
    setError(null);
    setTxResult(null);
    try {
      const built = await buildWrapSolTxInBrowser({
        walletAddress,
        lamports: plan.lamports,
      });
      const sent = await signAndSendBase64Transaction({
        transactionBase64: built.transactionBase64,
        connection,
        sendTransaction,
        signTransaction,
        lastValidBlockHeight: built.lastValidBlockHeight,
        walletName: wallet?.adapter.name,
        walletAddress,
      });
      setTxResult({
        signature: sent.signature,
        confirmed: sent.confirmed,
        action: "wrap",
        amountSol: plan.lamports / 1_000_000_000,
      });
      await loadState(walletAddress);
      if (onSuccess) {
        await onSuccess();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to wrap SOL to WSOL.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUnwrap() {
    if (!walletAddress || !state?.hasWsolAta) return;
    setSubmitting(true);
    setError(null);
    setTxResult(null);
    try {
      const unwrapAmount = state.wsolBalance + state.wsolRentSol;
      const built = await buildUnwrapWsolTxInBrowser({ walletAddress });
      const sent = await signAndSendBase64Transaction({
        transactionBase64: built.transactionBase64,
        connection,
        sendTransaction,
        signTransaction,
        lastValidBlockHeight: built.lastValidBlockHeight,
        walletName: wallet?.adapter.name,
        walletAddress,
      });
      setTxResult({
        signature: sent.signature,
        confirmed: sent.confirmed,
        action: "unwrap",
        amountSol: unwrapAmount,
      });
      await loadState(walletAddress);
      if (onSuccess) {
        await onSuccess();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to unwrap WSOL to SOL.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleFillMax() {
    const safeMax = Math.floor(plan.maxWrappableSol * 1_000_000) / 1_000_000;
    setAmount(safeMax > 0 ? String(safeMax) : "0");
  }

  const totalUnwrapSol = state ? state.wsolBalance + state.wsolRentSol : 0;

  return (
    <div
      className={cn(
        embedded
          ? "space-y-3 rounded-xl border border-[#E6DFC5] bg-[#FAF8F2] p-3.5"
          : "sapa-card space-y-3.5 p-5",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-full border border-[#E6DFC5] bg-[#EFE9D2] text-[#010101]">
            <ArrowDownUp className="h-3.5 w-3.5" />
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#010101]">
              SOL ↔ WSOL Wrap &amp; Unwrap
            </h3>
            <p className="text-[11px] text-[#655F56]">
              1:1 native conversion · zero slippage or DEX fee
            </p>
          </div>
        </div>

        {walletAddress && (
          <button
            type="button"
            disabled={loadingState}
            onClick={() => void loadState(walletAddress)}
            className="inline-flex items-center gap-1 rounded-full border border-[#E6DFC5] bg-white px-2.5 py-1 text-[11px] font-medium text-[#655F56] hover:border-[#010101] hover:text-[#010101] disabled:opacity-50"
          >
            <RefreshCw
              className={cn("h-3 w-3", loadingState && "animate-spin")}
            />
            Refresh
          </button>
        )}
      </div>

      {/* Mode toggle */}
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#E6DFC5] bg-[#F5F2E8] p-1">
        <button
          type="button"
          onClick={() => {
            setMode("wrap");
            setError(null);
          }}
          className={cn(
            "rounded-md py-1.5 text-xs font-semibold transition-colors",
            mode === "wrap"
              ? "bg-[#010101] text-[#D8EB5A]"
              : "text-[#655F56] hover:text-[#010101]",
          )}
        >
          Wrap (SOL → WSOL)
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("unwrap");
            setError(null);
          }}
          className={cn(
            "rounded-md py-1.5 text-xs font-semibold transition-colors",
            mode === "unwrap"
              ? "bg-[#010101] text-[#D8EB5A]"
              : "text-[#655F56] hover:text-[#010101]",
          )}
        >
          Unwrap (WSOL → SOL)
        </button>
      </div>

      {/* Live Balances */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-[#E6DFC5] bg-white px-3 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#655F56]">
            Native SOL
          </div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-[#010101]">
            {walletAddress
              ? state
                ? `${state.nativeSolBalance.toFixed(4)} SOL`
                : loadingState
                  ? "Loading..."
                  : "—"
              : "Connect wallet"}
          </div>
        </div>
        <div className="rounded-lg border border-[#E6DFC5] bg-white px-3 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#655F56]">
            Wrapped SOL (WSOL)
          </div>
          <div className="mt-0.5 font-mono text-xs font-semibold text-[#010101]">
            {walletAddress
              ? state
                ? `${state.wsolBalance.toFixed(4)} WSOL`
                : loadingState
                  ? "Loading..."
                  : "—"
              : "Connect wallet"}
          </div>
        </div>
      </div>

      {!walletAddress ? (
        <div className="rounded-lg border border-[#E6DFC5] bg-white px-3 py-2.5 text-xs text-[#655F56]">
          Connect your Solana wallet to wrap SOL or unwrap an existing WSOL account.
        </div>
      ) : mode === "wrap" ? (
        <div className="space-y-2.5">
          <div className="rounded-lg border border-[#E6DFC5] bg-white p-3">
            <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#655F56]">
              <span>Amount to Wrap</span>
              <span>
                Max wrappable:{" "}
                <strong className="font-mono text-[#010101]">
                  {plan.maxWrappableSol.toFixed(4)} SOL
                </strong>
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <input
                type="number"
                step="any"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                aria-label="SOL amount to wrap"
                className="w-full bg-transparent text-lg font-bold text-[#010101] outline-none tabular-nums"
              />
              <span className="shrink-0 rounded-full border border-[#E6DFC5] bg-[#FAF8F2] px-2.5 py-1 text-xs font-semibold text-[#010101]">
                SOL
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {WRAP_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setAmount(p)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[11px] font-medium",
                  amount === p
                    ? "border-[#010101] bg-[#010101] text-[#D8EB5A]"
                    : "border-[#E6DFC5] bg-white text-[#655F56] hover:border-[#010101]",
                )}
              >
                {p} SOL
              </button>
            ))}
            <button
              type="button"
              disabled={!state || plan.maxWrappableSol <= 0}
              onClick={handleFillMax}
              className="rounded-full border border-[#E6DFC5] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#010101] hover:border-[#010101] disabled:opacity-40"
            >
              Max
            </button>
          </div>

          <p className="text-[11px] text-[#655F56]">
            Keeps {plan.reserveSol} SOL in native SOL for transaction fees
            {state?.hasWsolAta ? "." : " and WSOL account creation rent (~0.0020 SOL, reclaimed on unwrap)."}
          </p>

          {state && !plan.valid && plan.error && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
              {plan.error}
            </div>
          )}

          <button
            type="button"
            disabled={!state || !plan.valid || submitting || loadingState}
            onClick={() => void handleWrap()}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[#010101] px-4 py-2.5 text-xs font-semibold text-[#D8EB5A] hover:bg-[#1a1a1a] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Wrap {Number(amount) > 0 ? `${amount} ` : ""}SOL → WSOL
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="rounded-lg border border-[#E6DFC5] bg-white p-3 text-xs">
            {state?.hasWsolAta ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[#655F56]">
                  <span>Wrapped SOL inside ATA</span>
                  <span className="font-mono font-semibold text-[#010101]">
                    {state.wsolBalance.toFixed(6)} WSOL
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#655F56]">
                  <span>Reclaimable account rent</span>
                  <span className="font-mono font-semibold text-emerald-700">
                    +{state.wsolRentSol.toFixed(6)} SOL
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-[#E6DFC5] pt-1.5 font-semibold text-[#010101]">
                  <span>Total returned to Native SOL</span>
                  <span className="font-mono">
                    {totalUnwrapSol.toFixed(6)} SOL
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-[#655F56]">
                {loadingState
                  ? "Checking WSOL token account..."
                  : "No active WSOL token account found in this wallet."}
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={!state?.hasWsolAta || submitting || loadingState}
            onClick={() => void handleUnwrap()}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[#010101] px-4 py-2.5 text-xs font-semibold text-[#D8EB5A] hover:bg-[#1a1a1a] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {state?.hasWsolAta
              ? `Unwrap ${totalUnwrapSol.toFixed(4)} WSOL → Native SOL`
              : "Nothing to Unwrap"}
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {txResult && (
        <div className="space-y-1.5 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900">
          <div className="font-semibold">
            {txResult.action === "wrap"
              ? `Wrapped ${txResult.amountSol.toFixed(4)} SOL → WSOL`
              : `Unwrapped ${txResult.amountSol.toFixed(4)} WSOL → Native SOL`}
          </div>
          <a
            href={`https://solscan.io/tx/${txResult.signature}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium underline"
          >
            View on Solscan <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}
    </div>
  );
}
