"use client";

import { useRouter } from "next/navigation";
import { Scale } from "lucide-react";
import { evaluateStockPeg, type UsMarketStatus } from "@/lib/market-utils";
import type { TokenizedStockItem } from "@/lib/types";
import { cn } from "@/lib/utils";

export function StockPegCompareTable({
  stocks,
  usMarketStatus,
  toPrice,
}: {
  stocks: TokenizedStockItem[];
  usMarketStatus: UsMarketStatus;
  toPrice: (usd: number | null | undefined) => string;
}) {
  const router = useRouter();

  if (stocks.length === 0) return null;

  return (
    <section className="sapa-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5DEC9] bg-[#E3F1E9]/45 px-3 py-2.5 text-xs font-bold text-[#1B4332] sm:px-5">
        <span className="inline-flex items-center gap-1.5">
          <Scale className="h-3.5 w-3.5" />
          Stock vs Token Peg Compare ({usMarketStatus.shortLabel})
        </span>
        <span className="text-[11px] font-normal text-[#655F56]">
          {usMarketStatus.detail}
        </span>
      </div>
      <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_auto] items-center gap-2 border-b border-[#E5DEC9] bg-[#EAE2D3]/35 px-3 py-2 text-[11px] font-bold text-[#655F56] sm:px-5">
        <span>Stock / Token</span>
        <span className="text-right">Real-World</span>
        <span className="text-right">Solana DEX</span>
        <span className="text-right">Spread</span>
      </div>
      <div className="divide-y divide-[#E5DEC9]/70">
        {stocks.map((stock) => {
          const peg = evaluateStockPeg({
            onchainPriceUsd: stock.onchainPriceUsd,
            referencePriceUsd: stock.referencePriceUsd,
            spreadPct: stock.spreadPct,
            symbol: stock.symbol,
            referenceSymbol: stock.referenceSymbol,
            marketSession: usMarketStatus.session,
          });
          return (
            <div
              key={`cmp-${stock.id}`}
              onClick={() =>
                router.push(`/markets/${encodeURIComponent(stock.solanaMint)}?kind=stock`)
              }
              className="grid cursor-pointer grid-cols-[minmax(0,1.15fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_auto] items-center gap-2 px-3 py-2.5 text-xs transition hover:bg-[#F4EFE6]/70 sm:px-5"
            >
              <div className="min-w-0">
                <p className="truncate font-extrabold text-[#181613]">
                  {stock.referenceSymbol} → {stock.symbol}
                </p>
                <p className="truncate text-[10px] text-[#655F56]">{stock.issuer}</p>
              </div>
              <p className="font-mono-num text-right font-semibold text-[#655F56]">
                {toPrice(stock.referencePriceUsd)}
              </p>
              <p className="font-mono-num text-right font-bold text-[#181613]">
                {toPrice(stock.onchainPriceUsd)}
              </p>
              <span
                className={cn(
                  "font-mono-num rounded-full px-2 py-0.5 text-[10px] font-bold",
                  peg.tone === "green"
                    ? "bg-[#E3F1E9] text-[#156141]"
                    : peg.tone === "amber"
                    ? "bg-[#F8ECD6] text-[#9A5B13]"
                    : peg.tone === "red"
                    ? "bg-[#F7E2E0] text-[#A62626]"
                    : "bg-[#EAE2D3] text-[#655F56]"
                )}
              >
                {peg.spreadPct !== null
                  ? `${peg.spreadPct >= 0 ? "+" : ""}${peg.spreadPct.toFixed(2)}%`
                  : "—"}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
