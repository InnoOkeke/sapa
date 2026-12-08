"use client";

import { ExternalLink, Globe } from "lucide-react";
import { formatCompactUsd, formatTokenPrice, type FiatCurrencyCode } from "@/lib/currencies";
import type { RwaProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Displays enriched CoinGecko `/rwas/{id}` metadata for tokenized US stocks, ETFs, and commodities.
 */
export function RwaProfileCard({
  rwa,
  issuer,
  currency,
  fx,
}: {
  rwa: RwaProfile;
  issuer: string | null;
  currency: FiatCurrencyCode;
  fx: number;
}) {
  const safeFx = fx > 0 ? fx : 1;
  const toPrice = (usd: number | null) =>
    usd !== null ? formatTokenPrice(usd * safeFx, currency) : "—";

  const horizons: Array<{ label: string; pct: number | null }> = [
    { label: "1H", pct: rwa.performance.h1 },
    { label: "24H", pct: rwa.performance.h24 },
    { label: "7D", pct: rwa.performance.d7 },
    { label: "30D", pct: rwa.performance.d30 },
    { label: "200D", pct: rwa.performance.d200 },
    { label: "1Y", pct: rwa.performance.y1 },
  ].filter((h) => h.pct !== null);

  return (
    <section className="sapa-card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
            <Globe className="h-4 w-4" />
            Global RWA Footprint
          </span>
          <span className="rounded-full bg-[#EAE2D3] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#181613]">
            {rwa.assetType}
          </span>
          {issuer && (
            <span className="rounded-full border border-[#E5DEC9] bg-[#FBF9F4] px-2.5 py-0.5 text-[10px] font-bold text-[#655F56]">
              Solana Issuer: {issuer}
            </span>
          )}
        </div>

        <a
          href={rwa.coingeckoRwaUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1B4332] hover:underline"
        >
          CoinGecko RWA
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-[#F4EFE6] p-3.5">
          <p className="text-[11px] font-semibold text-[#655F56]">Global Tokenized Cap</p>
          <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
            <span className="font-mono-num text-sm font-extrabold text-[#181613]">
              {rwa.globalTokenizedMarketCapUsd !== null
                ? formatCompactUsd(rwa.globalTokenizedMarketCapUsd)
                : "—"}
            </span>
            {rwa.marketCapChange24hPct !== null && (
              <span
                className={cn(
                  "font-mono-num text-[11px] font-bold",
                  rwa.marketCapChange24hPct >= 0 ? "text-[#156141]" : "text-[#A62626]"
                )}
              >
                {rwa.marketCapChange24hPct >= 0 ? "+" : ""}
                {rwa.marketCapChange24hPct.toFixed(2)}%
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-[#F4EFE6] p-3.5">
          <p className="text-[11px] font-semibold text-[#655F56]">Global 24h Volume</p>
          <p className="font-mono-num mt-1 text-sm font-extrabold text-[#181613]">
            {rwa.globalTokenizedVolume24hUsd !== null
              ? formatCompactUsd(rwa.globalTokenizedVolume24hUsd)
              : "—"}
          </p>
        </div>

        <div className="rounded-2xl bg-[#F4EFE6] p-3.5">
          <p className="text-[11px] font-semibold text-[#655F56]">Global 24h Range</p>
          <p className="font-mono-num mt-1 truncate text-xs font-extrabold text-[#181613]">
            {rwa.low24hUsd !== null && rwa.high24hUsd !== null
              ? `${toPrice(rwa.low24hUsd)} – ${toPrice(rwa.high24hUsd)}`
              : "—"}
          </p>
        </div>
      </div>

      {horizons.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {horizons.map((h) => {
            const val = h.pct!;
            const positive = val >= 0;
            return (
              <span
                key={h.label}
                className={cn(
                  "font-mono-num inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold",
                  positive
                    ? "bg-[#E3F1E9] text-[#156141]"
                    : "bg-[#F7E2E0] text-[#A62626]"
                )}
              >
                <span className="text-[#655F56]">{h.label}</span>
                {positive ? "+" : ""}
                {val.toFixed(2)}%
              </span>
            );
          })}
        </div>
      )}
    </section>
  );
}
