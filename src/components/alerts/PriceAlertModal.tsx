"use client";

import { useState } from "react";
import Link from "next/link";
import { Bell, CheckCircle2, TrendingDown, TrendingUp, X } from "lucide-react";
import { formatTokenPrice, type FiatCurrencyCode } from "@/lib/currencies";
import { formatUsdCompactPrice, type AlertDirection } from "@/lib/alerts";
import { cn } from "@/lib/utils";

const PCT_PRESETS = [-10, -5, 5, 10, 25] as const;

export function PriceAlertModal({
  open,
  onClose,
  walletAddress,
  mint,
  assetKind,
  symbol,
  name,
  imageUrl,
  currentPriceUsd,
  currency,
  fx,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  walletAddress: string;
  mint: string;
  assetKind: "token" | "stock" | "commodity";
  symbol: string;
  name: string;
  imageUrl: string | null;
  currentPriceUsd: number | null;
  currency: FiatCurrencyCode;
  fx: number;
  onCreated?: () => void;
}) {
  const safeFx = fx > 0 ? fx : 1;
  const initialDirection: AlertDirection = "above";
  const defaultTargetUsd =
    currentPriceUsd && currentPriceUsd > 0 ? currentPriceUsd * 1.05 : null;
  const [direction, setDirection] = useState<AlertDirection>(initialDirection);
  const [targetFiatInput, setTargetFiatInput] = useState<string>(() =>
    defaultTargetUsd ? String(Number((defaultTargetUsd * safeFx).toPrecision(5))) : ""
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdMsg, setCreatedMsg] = useState<string | null>(null);

  if (!open) return null;

  const parsedFiat = Number(targetFiatInput);
  const targetPriceUsd =
    Number.isFinite(parsedFiat) && parsedFiat > 0 ? parsedFiat / safeFx : null;

  const applyPctPreset = (pct: number) => {
    if (!currentPriceUsd || currentPriceUsd <= 0) return;
    const nextDirection: AlertDirection = pct >= 0 ? "above" : "below";
    const nextUsd = currentPriceUsd * (1 + pct / 100);
    setDirection(nextDirection);
    setTargetFiatInput(String(Number((nextUsd * safeFx).toPrecision(5))));
    setError(null);
    setCreatedMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletAddress) {
      setError("Connect your Solana wallet first to save price alerts.");
      return;
    }
    if (!targetPriceUsd || targetPriceUsd <= 0) {
      setError(`Enter a valid target price in ${currency}.`);
      return;
    }

    setSubmitting(true);
    setError(null);
    setCreatedMsg(null);
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          walletAddress,
          mint,
          assetKind,
          symbol,
          name,
          imageUrl,
          direction,
          targetPriceUsd,
          fiatCurrency: currency,
          targetPriceFiat: parsedFiat,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not create price alert.");
      }
      setCreatedMsg(
        `Saved! Alert will fire when ${symbol} goes ${direction} ${formatTokenPrice(
          parsedFiat,
          currency
        )}.`
      );
      onCreated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save price alert.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181613]/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Set price alert for ${symbol}`}
    >
      <div className="sapa-card w-full max-w-md p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#1B4332]" />
            <h2 className="font-display text-lg font-bold text-[#181613]">
              Price Alert · {symbol}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close alert modal"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#E5DEC9] bg-[#F4EFE6] text-[#655F56] hover:text-[#181613]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-1.5 text-xs text-[#655F56]">
          Live price:{" "}
          <span className="font-mono-num font-bold text-[#181613]">
            {currentPriceUsd !== null
              ? formatTokenPrice(currentPriceUsd * safeFx, currency)
              : "Unavailable"}
          </span>{" "}
          {currentPriceUsd !== null && `(${formatUsdCompactPrice(currentPriceUsd)})`}
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          {/* Direction */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDirection("above")}
              className={cn(
                "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-bold transition",
                direction === "above"
                  ? "border-[#156141] bg-[#E3F1E9] text-[#156141]"
                  : "border-[#E5DEC9] bg-[#F4EFE6]/70 text-[#655F56] hover:text-[#181613]"
              )}
            >
              <TrendingUp className="h-3.5 w-3.5" />
              Rises Above
            </button>
            <button
              type="button"
              onClick={() => setDirection("below")}
              className={cn(
                "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-bold transition",
                direction === "below"
                  ? "border-[#A62626] bg-[#F7E2E0] text-[#A62626]"
                  : "border-[#E5DEC9] bg-[#F4EFE6]/70 text-[#655F56] hover:text-[#181613]"
              )}
            >
              <TrendingDown className="h-3.5 w-3.5" />
              Drops Below
            </button>
          </div>

          {/* Preset Percentage Buttons */}
          {currentPriceUsd !== null && currentPriceUsd > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {PCT_PRESETS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => applyPctPreset(pct)}
                  className="font-mono-num cursor-pointer rounded-full border border-[#E5DEC9] bg-[#F4EFE6] px-2.5 py-1 text-[11px] font-bold text-[#181613] hover:border-[#1B4332]"
                >
                  {pct >= 0 ? "+" : ""}
                  {pct}%
                </button>
              ))}
            </div>
          )}

          {/* Target Input */}
          <div>
            <label
              htmlFor="alert-target-fiat"
              className="block text-[11px] font-bold uppercase tracking-wide text-[#655F56]"
            >
              Target Price ({currency})
            </label>
            <input
              id="alert-target-fiat"
              type="number"
              step="any"
              min="0"
              value={targetFiatInput}
              onChange={(e) => {
                setTargetFiatInput(e.target.value);
                setError(null);
              }}
              placeholder={`Enter target in ${currency}`}
              className="sapa-input font-mono-num mt-1.5 w-full bg-[#FBF9F4] px-3.5 py-2.5 text-sm font-bold text-[#181613]"
            />
            {targetPriceUsd !== null && (
              <p className="font-mono-num mt-1 text-[11px] text-[#655F56]">
                USD equivalent checked by cron: {formatUsdCompactPrice(targetPriceUsd)}
              </p>
            )}
          </div>

          {error && (
            <p className="rounded-2xl bg-[#F7E2E0] px-3.5 py-2.5 text-xs font-semibold text-[#A62626]">
              {error}
            </p>
          )}

          {createdMsg && (
            <div className="space-y-2 rounded-2xl bg-[#E3F1E9] px-3.5 py-3 text-xs font-semibold text-[#156141]">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{createdMsg}</span>
              </div>
              <Link
                href="/markets?tab=watchlist"
                className="inline-block font-bold underline"
              >
                Manage alerts &amp; link Telegram in Watchlist →
              </Link>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !walletAddress}
            className="sapa-btn-primary w-full px-5 py-3 text-sm disabled:opacity-60"
          >
            {!walletAddress
              ? "Connect Wallet First"
              : submitting
              ? "Saving Alert..."
              : "Save Price Alert"}
          </button>
        </form>
      </div>
    </div>
  );
}
