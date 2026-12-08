"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { ExternalLink, Trophy, Users } from "lucide-react";
import { readClientCache, writeClientCache } from "@/lib/client-cache";
import { formatCompactUsd, formatFiat, type FiatCurrencyCode } from "@/lib/currencies";
import type { TokenOnchainIntelResponse } from "@/lib/types";
import { cn, shortenAddress } from "@/lib/utils";

const SVG_W = 360;
const SVG_H = 96;
const PAD_X = 4;
const PAD_Y = 8;

export function OnchainIntelCards({
  mint,
  symbol,
  currency,
  fx,
}: {
  mint: string;
  symbol: string;
  currency: FiatCurrencyCode;
  fx: number;
}) {
  const gradId = useId().replace(/:/g, "");
  const [intel, setIntel] = useState<TokenOnchainIntelResponse | null>(() =>
    readClientCache<TokenOnchainIntelResponse>(`intel:${mint}`)
  );
  const [loading, setLoading] = useState(() => !readClientCache(`intel:${mint}`));

  useEffect(() => {
    const cacheKey = `intel:${mint}`;
    const cached = readClientCache<TokenOnchainIntelResponse>(cacheKey);
    if (cached) {
      Promise.resolve().then(() => {
        setIntel(cached);
        setLoading(false);
      });
      return;
    }

    let cancelled = false;
    Promise.resolve().then(async () => {
      if (cancelled) return;
      setLoading(true);
      try {
        const res = await fetch(`/api/markets/asset/${encodeURIComponent(mint)}/intel`);
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as TokenOnchainIntelResponse;
        if (!cancelled) {
          setIntel(json);
          writeClientCache(cacheKey, json, 180_000);
        }
      } catch {
        // Leave graceful fallback
      } finally {
        if (!cancelled) setLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [mint]);

  const holderGeo = useMemo(() => {
    const pts = intel?.holderGrowth.points || [];
    if (pts.length < 2) return null;
    const counts = pts.map((p) => p.count);
    const minC = Math.min(...counts);
    const maxC = Math.max(...counts);
    const span = maxC - minC || Math.max(1, maxC * 0.05);
    const plotW = SVG_W - PAD_X * 2;
    const plotH = SVG_H - PAD_Y * 2;

    const coords = pts.map((p, i) => {
      const x = PAD_X + (i / (pts.length - 1)) * plotW;
      const y = PAD_Y + plotH - ((p.count - minC) / span) * plotH;
      return { x, y };
    });

    const linePath = coords
      .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(2)},${c.y.toFixed(2)}`)
      .join(" ");
    const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(2)},${(
      PAD_Y + plotH
    ).toFixed(2)} L${coords[0].x.toFixed(2)},${(PAD_Y + plotH).toFixed(2)} Z`;

    const positive = (intel?.holderGrowth.deltaCount ?? 0) >= 0;
    return { linePath, areaPath, positive };
  }, [intel?.holderGrowth.deltaCount, intel?.holderGrowth.points]);

  const safeFx = fx > 0 ? fx : 1;
  const formatMoney = (usd: number) =>
    currency === "USD" ? formatCompactUsd(usd) : formatFiat(usd * safeFx, currency);

  if (loading && !intel) {
    return (
      <div className="grid gap-4 md:grid-cols-2">
        <div className="sapa-card h-48 animate-pulse" />
        <div className="sapa-card h-48 animate-pulse" />
      </div>
    );
  }

  if (!intel) return null;

  const { holderGrowth, smartMoney } = intel;
  const holderColor =
    holderGrowth.trend === "shrinking" ? "#A62626" : "#156141";

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {/* Card 1: Holder Growth (30D) */}
      <section className="sapa-card flex flex-col justify-between space-y-3 p-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
              <Users className="h-4 w-4" />
              Holder Growth (30D)
            </span>
            {holderGrowth.deltaPct !== null && (
              <span
                className={cn(
                  "font-mono-num rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                  holderGrowth.trend === "growing"
                    ? "bg-[#E3F1E9] text-[#156141]"
                    : holderGrowth.trend === "shrinking"
                    ? "bg-[#F7E2E0] text-[#A62626]"
                    : "bg-[#EAE2D3] text-[#181613]"
                )}
              >
                {holderGrowth.deltaPct >= 0 ? "+" : ""}
                {holderGrowth.deltaPct.toFixed(1)}%
              </span>
            )}
          </div>

          <p className="font-display font-mono-num mt-2 text-2xl font-extrabold text-[#181613]">
            {holderGrowth.latestCount !== null
              ? `${holderGrowth.latestCount.toLocaleString("en-US")} holders`
              : "—"}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#655F56]">
            {holderGrowth.headline}
          </p>
        </div>

        {holderGeo ? (
          <div>
            <svg viewBox={`0 0 ${SVG_W} ${SVG_H}`} className="h-24 w-full overflow-visible">
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={holderColor} stopOpacity="0.22" />
                  <stop offset="100%" stopColor={holderColor} stopOpacity="0.01" />
                </linearGradient>
              </defs>
              <path d={holderGeo.areaPath} fill={`url(#${gradId})`} />
              <path
                d={holderGeo.linePath}
                fill="none"
                stroke={holderColor}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <div className="font-mono-num mt-1 flex items-center justify-between text-[10px] text-[#655F56]">
              <span>Start: {holderGrowth.startCount?.toLocaleString("en-US")}</span>
              <span>
                {holderGrowth.deltaCount !== null &&
                  `${holderGrowth.deltaCount >= 0 ? "+" : ""}${holderGrowth.deltaCount.toLocaleString("en-US")} wallets`}
              </span>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[#E5DEC9] bg-[#F4EFE6]/60 px-3 py-4 text-center text-[11px] text-[#655F56]">
            30-day holder chart unavailable for {symbol}.
          </div>
        )}
      </section>

      {/* Card 2: Smart Money Top Traders */}
      <section className="sapa-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
            <Trophy className="h-4 w-4" />
            Smart Money Top Traders
          </span>
          {smartMoney.traders.length > 0 && (
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase",
                smartMoney.tone === "green"
                  ? "bg-[#E3F1E9] text-[#156141]"
                  : smartMoney.tone === "amber"
                  ? "bg-[#F8ECD6] text-[#9A5B13]"
                  : "bg-[#EAE2D3] text-[#655F56]"
              )}
            >
              {smartMoney.activeHoldingCount} holding
            </span>
          )}
        </div>

        <p className="text-xs leading-relaxed text-[#655F56]">{smartMoney.headline}</p>

        {smartMoney.traders.length > 0 && (
          <>
            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[#F4EFE6] p-3 text-xs">
              <div>
                <p className="text-[10px] font-semibold text-[#655F56]">Top-Trader Realized</p>
                <p className="font-mono-num font-bold text-[#156141]">
                  {formatMoney(smartMoney.totalRealizedUsd)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold text-[#655F56]">Still Held (Unrealized)</p>
                <p className="font-mono-num font-bold text-[#181613]">
                  {formatMoney(smartMoney.totalUnrealizedUsd)}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              {smartMoney.traders.slice(0, 5).map((t, idx) => (
                <a
                  key={t.address}
                  href={t.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#E5DEC9]/80 bg-[#FBF9F4] px-3 py-2 text-[11px] transition hover:border-[#1B4332]/40"
                >
                  <div className="min-w-0">
                    <p className="font-mono-num truncate font-bold text-[#181613]">
                      #{idx + 1} {t.label || shortenAddress(t.address, 4)}
                    </p>
                    <p className="font-mono-num text-[10px] text-[#655F56]">
                      {t.totalBuyCount} buys · {t.totalSellCount} sells
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 text-right">
                    <span className="font-mono-num font-bold text-[#156141]">
                      {t.realizedPnlUsd !== null ? `+${formatMoney(t.realizedPnlUsd)}` : "—"}
                    </span>
                    <ExternalLink className="h-3 w-3 text-[#655F56]" />
                  </div>
                </a>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
