"use client";

import { useState } from "react";
import { ArrowLeftRight, Clock, Scale } from "lucide-react";
import { formatFiat, formatTokenPrice, type FiatCurrencyCode } from "@/lib/currencies";
import { evaluateStockPeg, getUsMarketStatus } from "@/lib/market-utils";
import { cn } from "@/lib/utils";

const ORDER_PRESETS_USD = [100, 500, 1000] as const;

export function StockPegCompareCard({
  symbol,
  referenceSymbol,
  issuer,
  onchainPriceUsd,
  referencePriceUsd,
  spreadPct,
  currency,
  fx,
}: {
  symbol: string;
  referenceSymbol: string;
  issuer: string | null;
  onchainPriceUsd: number | null;
  referencePriceUsd: number | null;
  spreadPct: number | null;
  currency: FiatCurrencyCode;
  fx: number;
}) {
  const [marketStatus] = useState(() => getUsMarketStatus());
  const [orderUsd, setOrderUsd] = useState<number>(500);

  const peg = evaluateStockPeg({
    onchainPriceUsd,
    referencePriceUsd,
    spreadPct,
    symbol,
    referenceSymbol,
    marketSession: marketStatus.session,
  });

  const toPrice = (usd: number | null) =>
    usd !== null && Number.isFinite(usd) ? formatTokenPrice(usd * fx, currency) : "—";

  const clampedMarkerPct =
    peg.spreadPct !== null
      ? Math.min(100, Math.max(0, 50 + (peg.spreadPct / 3) * 50))
      : 50;

  const refShares =
    referencePriceUsd && referencePriceUsd > 0 ? orderUsd / referencePriceUsd : null;
  const tokenShares =
    onchainPriceUsd && onchainPriceUsd > 0 ? orderUsd / onchainPriceUsd : null;
  const orderCostDeltaUsd =
    peg.spreadPct !== null ? (orderUsd * peg.spreadPct) / 100 : null;

  return (
    <section className="sapa-card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-[#1B4332]" />
          <h2 className="font-display text-base font-bold text-[#181613]">
            Stock vs Token Compare
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold",
              marketStatus.tone === "green"
                ? "bg-[#E3F1E9] text-[#156141]"
                : marketStatus.tone === "amber"
                ? "bg-[#F8ECD6] text-[#9A5B13]"
                : "bg-[#EAE2D3] text-[#655F56]"
            )}
          >
            <Clock className="h-3 w-3" />
            {marketStatus.shortLabel}
          </span>

          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 text-[11px] font-bold",
              peg.tone === "green"
                ? "bg-[#E3F1E9] text-[#156141]"
                : peg.tone === "amber"
                ? "bg-[#F8ECD6] text-[#9A5B13]"
                : peg.tone === "red"
                ? "bg-[#F7E2E0] text-[#A62626]"
                : "bg-[#EAE2D3] text-[#655F56]"
            )}
          >
            {peg.label}
          </span>
        </div>
      </div>

      {/* Side-by-Side Comparison Grid */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6]/70 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#655F56]">
            Real-World {referenceSymbol}
          </p>
          <p className="font-display font-mono-num mt-1 text-xl font-extrabold text-[#181613]">
            {toPrice(referencePriceUsd)}
          </p>
          <p className="mt-1 text-[11px] text-[#655F56]">NYSE / Nasdaq reference quote</p>
        </div>

        <div className="rounded-2xl border border-[#1B4332]/25 bg-[#FBF9F4] p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#1B4332]">
              Solana {symbol}
            </p>
            {peg.spreadPct !== null && (
              <span
                className={cn(
                  "font-mono-num rounded-full px-2 py-0.5 text-[10px] font-bold",
                  peg.tone === "green"
                    ? "bg-[#E3F1E9] text-[#156141]"
                    : peg.tone === "amber"
                    ? "bg-[#F8ECD6] text-[#9A5B13]"
                    : "bg-[#F7E2E0] text-[#A62626]"
                )}
              >
                {peg.spreadPct >= 0 ? "+" : ""}
                {peg.spreadPct.toFixed(2)}%
              </span>
            )}
          </div>
          <p className="font-display font-mono-num mt-1 text-xl font-extrabold text-[#181613]">
            {toPrice(onchainPriceUsd)}
          </p>
          <p className="font-mono-num mt-1 text-[11px] text-[#655F56]">
            {issuer || "Onchain DEX"}
            {peg.diffUsd !== null
              ? ` · ${peg.diffUsd >= 0 ? "+" : ""}${formatTokenPrice(peg.diffUsd * fx, currency)} vs ref`
              : ""}
          </p>
        </div>
      </div>

      {/* Visual Peg Spread Scale */}
      {peg.spreadPct !== null && (
        <div className="rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6]/55 p-3.5">
          <div className="flex items-center justify-between text-[10px] font-bold text-[#655F56]">
            <span>-3% Discount</span>
            <span className="text-[#181613]">0% Fair Peg</span>
            <span>+3% Premium</span>
          </div>
          <div className="relative mt-2 h-2.5 rounded-full bg-gradient-to-r from-[#C84B31]/30 via-[#E3F1E9] to-[#C84B31]/30">
            <div className="absolute top-0 bottom-0 left-1/2 w-0.5 -translate-x-1/2 bg-[#1B4332]/60" />
            <div
              className={cn(
                "absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#FBF9F4] shadow-xs",
                peg.tone === "green"
                  ? "bg-[#156141]"
                  : peg.tone === "amber"
                  ? "bg-[#9A5B13]"
                  : "bg-[#A62626]"
              )}
              style={{ left: `${clampedMarkerPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Order Size Comparison */}
      {refShares !== null && tokenShares !== null && (
        <div className="rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#181613]">
              <ArrowLeftRight className="h-3.5 w-3.5 text-[#1B4332]" />
              Order Impact Check
            </span>
            <div className="inline-flex items-center gap-1 rounded-full bg-[#F4EFE6] p-0.5">
              {ORDER_PRESETS_USD.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setOrderUsd(preset)}
                  className={cn(
                    "font-mono-num cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-bold transition",
                    orderUsd === preset
                      ? "bg-[#1B4332] text-[#FBF9F4]"
                      : "text-[#655F56] hover:text-[#181613]"
                  )}
                >
                  ${preset}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
            <div>
              <p className="text-[10px] font-medium text-[#655F56]">Wall St. Shares</p>
              <p className="font-mono-num font-bold text-[#181613]">
                {refShares.toFixed(4)} {referenceSymbol}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-medium text-[#655F56]">Solana Shares</p>
              <p className="font-mono-num font-bold text-[#181613]">
                {tokenShares.toFixed(4)} {symbol}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-medium text-[#655F56]">Peg Difference</p>
              <p
                className={cn(
                  "font-mono-num font-bold",
                  orderCostDeltaUsd !== null && orderCostDeltaUsd > 0
                    ? "text-[#9A5B13]"
                    : "text-[#156141]"
                )}
              >
                {orderCostDeltaUsd !== null
                  ? `${orderCostDeltaUsd >= 0 ? "+" : ""}${formatFiat(orderCostDeltaUsd * fx, currency)}`
                  : "—"}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5DEC9] pt-3 text-xs leading-relaxed text-[#655F56]">
        <p className="flex-1">{peg.explanation}</p>
        <span className="font-mono-num shrink-0 text-[11px] font-semibold text-[#181613]">
          {marketStatus.etTimeLabel}
        </span>
      </div>
    </section>
  );
}
