"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { LineChart } from "lucide-react";
import { formatFiat, type FiatCurrencyCode } from "@/lib/currencies";
import {
  computePortfolioHistoryStats,
  type PortfolioHistoryPoint,
  type PortfolioHistoryRange,
  type PortfolioHistoryResponse,
} from "@/lib/portfolio-stats";
import { cn } from "@/lib/utils";

const RANGES: Array<{ key: PortfolioHistoryRange; label: string }> = [
  { key: "24h", label: "24H" },
  { key: "7d", label: "7D" },
  { key: "30d", label: "30D" },
];

const SVG_W = 640;
const SVG_H = 180;
const PAD_X = 8;
const PAD_TOP = 14;
const PLOT_H = 152;

function formatPointTime(iso: string, range: PortfolioHistoryRange): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (range === "24h") {
    return date.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
  }
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
  });
}

export function PortfolioChart({
  walletAddress,
  currentTotalUsd,
  currentStocksUsd,
  currentCryptoUsd,
  currentStableUsd,
  updatedAt,
  currency,
  fx,
  hideBalances = false,
}: {
  walletAddress: string;
  currentTotalUsd: number;
  currentStocksUsd: number;
  currentCryptoUsd: number;
  currentStableUsd: number;
  updatedAt: string;
  currency: FiatCurrencyCode;
  fx: number;
  hideBalances?: boolean;
}) {
  const gradId = useId().replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [range, setRange] = useState<PortfolioHistoryRange>("7d");
  const [history, setHistory] = useState<PortfolioHistoryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!walletAddress) return;
    let cancelled = false;
    Promise.resolve().then(async () => {
      if (cancelled) return;
      setLoading(true);
      setError(null);
      setHoverIdx(null);
      try {
        const res = await fetch(
          `/api/wallet/${encodeURIComponent(walletAddress)}/history?range=${range}`,
          { cache: "no-store" }
        );
        const json = (await res.json()) as PortfolioHistoryResponse & { error?: string };
        if (!res.ok) {
          throw new Error(json.error || "Failed to load Pocket history.");
        }
        if (!cancelled) {
          setHistory(json);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load Pocket history.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [range, walletAddress]);

  const mergedPoints = useMemo<PortfolioHistoryPoint[]>(() => {
    if (!history) return [];
    const base = [...history.points];
    const last = base[base.length - 1];
    const lastMs = last ? new Date(last.timestamp).getTime() : 0;
    const nowMs = new Date(updatedAt).getTime();

    if (Number.isFinite(nowMs) && (base.length === 0 || nowMs - lastMs > 300_000)) {
      base.push({
        timestamp: new Date(nowMs).toISOString(),
        totalUsd: currentTotalUsd,
        stocksUsd: currentStocksUsd,
        cryptoUsd: currentCryptoUsd,
        stableUsd: currentStableUsd,
      });
    }
    return base;
  }, [
    currentCryptoUsd,
    currentStableUsd,
    currentStocksUsd,
    currentTotalUsd,
    history,
    updatedAt,
  ]);

  const stats = useMemo(() => computePortfolioHistoryStats(mergedPoints), [mergedPoints]);

  const chartGeometry = useMemo(() => {
    if (mergedPoints.length < 2) return null;
    const values = mergedPoints.map((p) => p.totalUsd);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const pad = maxVal === minVal ? Math.max(maxVal * 0.02, 0.5) : (maxVal - minVal) * 0.1;
    const domainMin = Math.max(0, minVal - pad);
    const domainMax = maxVal + pad;
    const span = domainMax - domainMin || 1;

    const plotW = SVG_W - PAD_X * 2;
    const xAt = (i: number) => PAD_X + (i / (mergedPoints.length - 1)) * plotW;
    const yAt = (val: number) => PAD_TOP + PLOT_H - ((val - domainMin) / span) * PLOT_H;

    const coords = mergedPoints.map((p, i) => ({
      x: xAt(i),
      y: yAt(p.totalUsd),
      point: p,
    }));

    const linePath = coords
      .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(2)},${c.y.toFixed(2)}`)
      .join(" ");

    const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(2)},${(
      PAD_TOP + PLOT_H
    ).toFixed(2)} L${coords[0].x.toFixed(2)},${(PAD_TOP + PLOT_H).toFixed(2)} Z`;

    const first = mergedPoints[0].totalUsd;
    const last = mergedPoints[mergedPoints.length - 1].totalUsd;

    return {
      firstY: yAt(first),
      coords,
      linePath,
      areaPath,
      positive: last >= first,
    };
  }, [mergedPoints]);

  const handleScrubClientX = useCallback(
    (clientX: number) => {
      if (!svgRef.current || mergedPoints.length < 2) return;
      const rect = svgRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const idx = Math.min(
        mergedPoints.length - 1,
        Math.max(0, Math.round(ratio * (mergedPoints.length - 1)))
      );
      setHoverIdx(idx);
    },
    [mergedPoints.length]
  );

  const clearHover = useCallback(() => {
    setHoverIdx(null);
  }, []);

  const toFiat = useCallback((usd: number) => formatFiat(usd * fx, currency), [currency, fx]);

  const activePoint =
    hoverIdx !== null && mergedPoints[hoverIdx]
      ? mergedPoints[hoverIdx]
      : mergedPoints[mergedPoints.length - 1] ?? null;

  const strokeColor = chartGeometry?.positive ?? true ? "#156141" : "#A62626";
  const hoveredCoord =
    chartGeometry && hoverIdx !== null && chartGeometry.coords[hoverIdx]
      ? chartGeometry.coords[hoverIdx]
      : null;

  return (
    <div className="mt-5 border-t border-[#E5DEC9] pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1B4332]">
            <LineChart className="h-3.5 w-3.5" />
            Pocket History
          </span>
          {stats.changeUsd !== null && (
            <span
              className={cn(
                "font-mono-num rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                stats.changeUsd >= 0
                  ? "bg-[#E3F1E9] text-[#156141]"
                  : "bg-[#F7E2E0] text-[#A62626]"
              )}
            >
              {!hideBalances && `${stats.changeUsd >= 0 ? "+" : ""}${toFiat(stats.changeUsd)} `}
              {stats.changePct !== null &&
                `(${stats.changePct >= 0 ? "+" : ""}${stats.changePct.toFixed(2)}%)`}
            </span>
          )}
        </div>

        <div className="inline-flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] p-1">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={cn(
                "font-mono-num cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-bold transition",
                range === r.key
                  ? "bg-[#1B4332] text-[#FBF9F4]"
                  : "text-[#655F56] hover:text-[#181613]"
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {loading && !history ? (
        <div className="mt-3 h-36 w-full animate-pulse rounded-2xl bg-[#EAE2D3]/70" />
      ) : error ? (
        <div className="mt-3 rounded-2xl border border-[#A62626]/25 bg-[#F7E2E0]/70 px-4 py-3 text-xs text-[#A62626]">
          {error}
        </div>
      ) : mergedPoints.length < 2 || !chartGeometry ? (
        <div className="mt-3 rounded-2xl border border-dashed border-[#E5DEC9] bg-[#F4EFE6]/70 px-4 py-5 text-xs leading-relaxed text-[#655F56]">
          <p className="font-semibold text-[#181613]">Tracking started</p>
          <p className="mt-1">
            SAPA saves hourly Pocket snapshots automatically as you check in, building your{" "}
            {range.toUpperCase()} curve without synthetic estimates.
          </p>
          {mergedPoints[0] && (
            <p className="font-mono-num mt-2 text-[11px] text-[#655F56]">
              Latest snapshot: {formatPointTime(mergedPoints[0].timestamp, range)} ·{" "}
              {hideBalances ? "••••••" : toFiat(mergedPoints[0].totalUsd)}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-3">
          {activePoint && (
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#655F56]">
              <span className="font-mono-num font-semibold text-[#181613]">
                {hoverIdx !== null ? formatPointTime(activePoint.timestamp, range) : "Latest"}:{" "}
                {hideBalances ? "••••••" : toFiat(activePoint.totalUsd)}
              </span>
              {!hideBalances && (
                <span className="font-mono-num">
                  High {stats.highUsd !== null ? toFiat(stats.highUsd) : "—"} · Low{" "}
                  {stats.lowUsd !== null ? toFiat(stats.lowUsd) : "—"}
                </span>
              )}
            </div>
          )}

          <svg
            ref={svgRef}
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            className="h-40 w-full touch-none select-none overflow-visible"
            onMouseMove={(e) => handleScrubClientX(e.clientX)}
            onMouseLeave={clearHover}
            onTouchStart={(e) => {
              if (e.touches[0]) handleScrubClientX(e.touches[0].clientX);
            }}
            onTouchMove={(e) => {
              if (e.touches[0]) handleScrubClientX(e.touches[0].clientX);
            }}
            onTouchEnd={clearHover}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
                <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
              </linearGradient>
            </defs>

            <line
              x1={PAD_X}
              x2={SVG_W - PAD_X}
              y1={chartGeometry.firstY}
              y2={chartGeometry.firstY}
              stroke="#655F56"
              strokeOpacity="0.25"
              strokeDasharray="4 4"
              strokeWidth="1"
            />

            <path d={chartGeometry.areaPath} fill={`url(#${gradId})`} />
            <path
              d={chartGeometry.linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {hoveredCoord && (
              <>
                <line
                  x1={hoveredCoord.x}
                  x2={hoveredCoord.x}
                  y1={PAD_TOP}
                  y2={PAD_TOP + PLOT_H}
                  stroke="#181613"
                  strokeOpacity="0.22"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                <circle
                  cx={hoveredCoord.x}
                  cy={hoveredCoord.y}
                  r="4.5"
                  fill="#FBF9F4"
                  stroke={strokeColor}
                  strokeWidth="2.5"
                />
              </>
            )}
          </svg>

          <div className="mt-1 flex items-center justify-between text-[10px] font-medium text-[#655F56]">
            <span>{formatPointTime(mergedPoints[0].timestamp, range)}</span>
            <span>
              {history?.snapshotCount ?? mergedPoints.length} hourly{" "}
              {(history?.snapshotCount ?? mergedPoints.length) === 1 ? "snapshot" : "snapshots"}
            </span>
            <span>
              {formatPointTime(mergedPoints[mergedPoints.length - 1].timestamp, range)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
