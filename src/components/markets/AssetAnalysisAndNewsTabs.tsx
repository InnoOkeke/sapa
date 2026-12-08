"use client";

import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Newspaper,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { OnchainIntelCards } from "@/components/markets/OnchainIntelCards";
import type { FiatCurrencyCode } from "@/lib/currencies";
import type { AssetDetailResponse } from "@/lib/types";
import { cn, formatCompactAge } from "@/lib/utils";

function SmallPctBadge({ pct, label }: { pct: number | null | undefined; label: string }) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return null;
  const positive = pct >= 0;
  return (
    <span
      className={cn(
        "font-mono-num inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold",
        positive ? "bg-[#E3F1E9] text-[#156141]" : "bg-[#F7E2E0] text-[#A62626]"
      )}
    >
      {positive ? "+" : ""}
      {pct.toFixed(2)}% {label}
    </span>
  );
}

export function AssetAnalysisTab({
  detail,
  currency,
  fx,
}: {
  detail: AssetDetailResponse;
  currency: FiatCurrencyCode;
  fx: number;
}) {
  return (
    <div className="space-y-5">
      <section className="sapa-card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
          <Sparkles className="h-4 w-4" />
          SAPA Live Analysis
        </span>
        {detail.gtScore !== null && (
          <span className="font-mono-num rounded-full bg-[#EAE2D3] px-2.5 py-0.5 text-[11px] font-bold text-[#181613]">
            CoinGecko Score {Math.round(detail.gtScore)}/100
          </span>
        )}
      </div>

      <h2 className="font-display text-lg font-extrabold text-[#181613]">
        {detail.analysisHeadline}
      </h2>

      {(detail.priceChangePct.h24 !== null ||
        detail.priceChangePct.d7 !== null ||
        detail.priceChangePct.d30 !== null) && (
        <div className="flex flex-wrap items-center gap-2">
          <SmallPctBadge pct={detail.priceChangePct.h24} label="24h" />
          <SmallPctBadge pct={detail.priceChangePct.d7} label="7d" />
          <SmallPctBadge pct={detail.priceChangePct.d30} label="30d" />
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {detail.analysisSignals.map((sig) => (
          <div
            key={sig.label}
            className="rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6]/70 p-3.5"
          >
            <div className="flex items-center gap-2">
              {sig.status === "good" && (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#156141]" />
              )}
              {sig.status === "warn" && (
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#9A5B13]" />
              )}
              {sig.status === "bad" && (
                <ShieldAlert className="h-4 w-4 shrink-0 text-[#A62626]" />
              )}
              {sig.status === "neutral" && (
                <Activity className="h-4 w-4 shrink-0 text-[#1B4332]" />
              )}
              <p className="text-xs font-bold text-[#181613]">{sig.label}</p>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#655F56]">{sig.detail}</p>
          </div>
        ))}
      </div>

      {detail.gtScoreDetails && (
        <div className="rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4] p-4">
          <p className="text-xs font-bold text-[#181613]">
            CoinGecko Onchain Quality Breakdown
          </p>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-5">
            {(
              [
                ["Pool", detail.gtScoreDetails.pool],
                ["Txns", detail.gtScoreDetails.transaction],
                ["Age", detail.gtScoreDetails.creation],
                ["Info", detail.gtScoreDetails.info],
                ["Holders", detail.gtScoreDetails.holders],
              ] as const
            ).map(([pillar, val]) => (
              <div key={pillar} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#655F56]">{pillar}</span>
                  <span className="font-mono-num font-bold text-[#181613]">
                    {val !== null ? Math.round(val) : "—"}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[#EAE2D3]">
                  <div
                    className="h-full rounded-full bg-[#1B4332]"
                    style={{
                      width: `${val !== null ? Math.min(100, Math.max(4, val)) : 0}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      </section>

      {detail.kind === "token" && (
        <OnchainIntelCards
          mint={detail.mint}
          symbol={detail.symbol}
          currency={currency}
          fx={fx}
        />
      )}
    </div>
  );
}

export function AssetNewsTab({ detail }: { detail: AssetDetailResponse }) {
  return (
    <section className="sapa-card space-y-3 p-5 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Newspaper className="h-4 w-4 text-[#1B4332]" />
          <h2 className="font-display text-base font-bold text-[#181613]">
            {detail.assetNews.length > 0
              ? `${detail.symbol} News & Headlines`
              : "Solana & Market Pulse"}
          </h2>
        </div>
        <span className="text-[11px] font-semibold text-[#655F56]">Via CoinGecko News</span>
      </div>

      {detail.assetNews.length === 0 && (
        <p className="text-xs text-[#655F56]">
          No CoinGecko headlines specifically tag {detail.symbol} right now. Latest
          broader market headlines:
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {(detail.assetNews.length > 0 ? detail.assetNews : detail.marketPulseNews).map(
          (art) => (
            <a
              key={art.id}
              href={art.url}
              target="_blank"
              rel="noopener noreferrer"
              className="sapa-card-soft group flex items-start justify-between gap-3 p-4 transition hover:border-[#1B4332]/40"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[#1B4332]">
                  <span className="rounded-full bg-[#E3F1E9] px-2 py-0.5">
                    {art.sourceName}
                  </span>
                  <span className="font-mono-num text-[#655F56]">
                    {formatCompactAge(art.postedAt)}
                  </span>
                </div>
                <h3 className="mt-1.5 line-clamp-2 text-xs font-bold leading-snug text-[#181613] group-hover:text-[#1B4332]">
                  {art.title}
                </h3>
              </div>
              <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-[#655F56]" />
            </a>
          )
        )}
      </div>
    </section>
  );
}
