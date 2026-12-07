"use client";

import { useCallback, useId, useMemo, useRef, useState } from "react";
import { CandlestickChart, LineChart } from "lucide-react";
import { formatTokenPrice, type FiatCurrencyCode } from "@/lib/currencies";
import type { ChartCandlePoint, ChartRangeKey } from "@/lib/types";
import { cn } from "@/lib/utils";

const RANGES: Array<{ key: ChartRangeKey; label: string }> = [
  { key: "1h", label: "1H" },
  { key: "24h", label: "24H" },
  { key: "7d", label: "7D" },
  { key: "30d", label: "30D" },
  { key: "90d", label: "90D" },
];

const SVG_W = 720;
const SVG_H = 260;
const PAD_X = 10;
const PAD_TOP = 16;
const PRICE_H = 196;
const VOL_BOTTOM = 250;
const VOL_H = 28;

/**
 * Interactive scrubbable price & candlestick SVG chart powered by CoinGecko OHLCV & Market Chart.
 */
export function AssetPriceChart({
  points,
  range,
  onRangeChange,
  loading,
  currency,
  fx,
  onHoverPoint,
}: {
  points: ChartCandlePoint[];
  range: ChartRangeKey;
  onRangeChange: (next: ChartRangeKey) => void;
  loading: boolean;
  currency: FiatCurrencyCode;
  fx: number;
  onHoverPoint?: (point: ChartCandlePoint | null) => void;
}) {
  const gradId = useId().replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [mode, setMode] = useState<"line" | "candles">("line");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const hasCandles = useMemo(
    () => points.some((p) => p.high > p.low * 1.0001),
    [points]
  );
  const activeMode = mode === "candles" && hasCandles ? "candles" : "line";

  const metrics = useMemo(() => {
    if (points.length < 2) return null;
    const highs = points.map((p) => (activeMode === "candles" ? p.high : p.close));
    const lows = points.map((p) => (activeMode === "candles" ? p.low : p.close));
    const minP = Math.min(...lows);
    const maxP = Math.max(...highs);
    const pad = maxP === minP ? minP * 0.02 || 0.0001 : (maxP - minP) * 0.08;
    const domainMin = Math.max(0, minP - pad);
    const domainMax = maxP + pad;
    const span = domainMax - domainMin || 1;

    const plotW = SVG_W - PAD_X * 2;
    const xAt = (i: number) => PAD_X + (i / (points.length - 1)) * plotW;
    const yAt = (price: number) => PAD_TOP + PRICE_H - ((price - domainMin) / span) * PRICE_H;

    const maxVol = Math.max(...points.map((p) => p.volume), 0);

    const lineCoords = points.map((p, i) => ({
      x: xAt(i),
      y: yAt(p.close),
      point: p,
    }));

    const linePath = lineCoords
      .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(2)},${c.y.toFixed(2)}`)
      .join(" ");

    const areaPath = `${linePath} L${lineCoords[lineCoords.length - 1].x.toFixed(2)},${(
      PAD_TOP + PRICE_H
    ).toFixed(2)} L${lineCoords[0].x.toFixed(2)},${(PAD_TOP + PRICE_H).toFixed(2)} Z`;

    const first = points[0].close;
    const last = points[points.length - 1].close;
    const positive = last >= first;

    return {
      minP,
      maxP,
      firstY: yAt(first),
      xAt,
      yAt,
      maxVol,
      lineCoords,
      linePath,
      areaPath,
      positive,
    };
  }, [activeMode, points]);

  const handleScrubClientX = useCallback(
    (clientX: number) => {
      if (!svgRef.current || points.length < 2) return;
      const rect = svgRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const idx = Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1))));
      setHoverIdx(idx);
      onHoverPoint?.(points[idx]);
    },
    [onHoverPoint, points]
  );

  const clearHover = useCallback(() => {
    setHoverIdx(null);
    onHoverPoint?.(null);
  }, [onHoverPoint]);

  const strokeColor = metrics?.positive ?? true ? "#156141" : "#A62626";
  const hoveredCoord =
    metrics && hoverIdx !== null && metrics.lineCoords[hoverIdx]
      ? metrics.lineCoords[hoverIdx]
      : null;

  return (
    <div className="sapa-card p-4 sm:p-6">
      {/* Top Toolbar: Range + Line/Candle Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] p-1">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => {
                setHoverIdx(null);
                onHoverPoint?.(null);
                onRangeChange(r.key);
              }}
              className={cn(
                "font-mono-num cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition",
                range === r.key
                  ? "bg-[#1B4332] text-[#FBF9F4] shadow-xs"
                  : "text-[#655F56] hover:text-[#181613]"
              )}
            >
              {r.label}
            </button>
          ))}
        </div>

        {hasCandles && (
          <div className="inline-flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] p-1">
            <button
              type="button"
              onClick={() => setMode("line")}
              title="Area line chart"
              className={cn(
                "inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition",
                activeMode === "line"
                  ? "bg-[#181613] text-[#FBF9F4]"
                  : "text-[#655F56] hover:text-[#181613]"
              )}
            >
              <LineChart className="h-3.5 w-3.5" />
              Line
            </button>
            <button
              type="button"
              onClick={() => setMode("candles")}
              title="OHLC candlesticks"
              className={cn(
                "inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition",
                activeMode === "candles"
                  ? "bg-[#181613] text-[#FBF9F4]"
                  : "text-[#655F56] hover:text-[#181613]"
              )}
            >
              <CandlestickChart className="h-3.5 w-3.5" />
              Candles
            </button>
          </div>
        )}
      </div>

      {/* Chart Canvas */}
      <div className="relative mt-4">
        {loading && points.length === 0 ? (
          <div className="h-60 w-full animate-pulse rounded-2xl bg-[#EAE2D3]/60" />
        ) : !metrics ? (
          <div className="flex h-56 items-center justify-center rounded-2xl border border-dashed border-[#E5DEC9] bg-[#F4EFE6]/60 text-xs text-[#655F56]">
            Historical price chart unavailable for this timeframe.
          </div>
        ) : (
          <div className="relative">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className="h-56 w-full touch-none select-none overflow-visible sm:h-64"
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
                  <stop offset="0%" stopColor={strokeColor} stopOpacity="0.24" />
                  <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Dashed Opening Baseline */}
              <line
                x1={PAD_X}
                x2={SVG_W - PAD_X}
                y1={metrics.firstY}
                y2={metrics.firstY}
                stroke="#655F56"
                strokeOpacity="0.28"
                strokeDasharray="4 4"
                strokeWidth="1"
              />

              {/* Subtle Volume Bars */}
              {metrics.maxVol > 0 &&
                points.map((p, i) => {
                  const barH = Math.max(1.5, (p.volume / metrics.maxVol) * VOL_H);
                  const w = Math.max(2, (SVG_W - PAD_X * 2) / points.length - 1.5);
                  const x = metrics.xAt(i) - w / 2;
                  const bull = p.close >= p.open;
                  return (
                    <rect
                      key={`vol-${p.timestamp}`}
                      x={x}
                      y={VOL_BOTTOM - barH}
                      width={w}
                      height={barH}
                      rx={1}
                      fill={bull ? "#156141" : "#A62626"}
                      fillOpacity="0.2"
                    />
                  );
                })}

              {activeMode === "line" ? (
                <>
                  <path d={metrics.areaPath} fill={`url(#${gradId})`} />
                  <path
                    d={metrics.linePath}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              ) : (
                points.map((p, i) => {
                  const cx = metrics.xAt(i);
                  const yHigh = metrics.yAt(p.high);
                  const yLow = metrics.yAt(p.low);
                  const yOpen = metrics.yAt(p.open);
                  const yClose = metrics.yAt(p.close);
                  const bull = p.close >= p.open;
                  const color = bull ? "#156141" : "#A62626";
                  const bodyTop = Math.min(yOpen, yClose);
                  const bodyH = Math.max(2, Math.abs(yClose - yOpen));
                  const candleW = Math.max(3, Math.min(10, (SVG_W - PAD_X * 2) / points.length - 2));
                  return (
                    <g key={`c-${p.timestamp}`}>
                      <line x1={cx} x2={cx} y1={yHigh} y2={yLow} stroke={color} strokeWidth="1.4" />
                      <rect
                        x={cx - candleW / 2}
                        y={bodyTop}
                        width={candleW}
                        height={bodyH}
                        rx="1.5"
                        fill={color}
                      />
                    </g>
                  );
                })
              )}

              {/* Hover Crosshair */}
              {hoveredCoord && (
                <g>
                  <line
                    x1={hoveredCoord.x}
                    x2={hoveredCoord.x}
                    y1={PAD_TOP}
                    y2={VOL_BOTTOM}
                    stroke="#181613"
                    strokeOpacity="0.35"
                    strokeDasharray="3 3"
                    strokeWidth="1.2"
                  />
                  <circle
                    cx={hoveredCoord.x}
                    cy={hoveredCoord.y}
                    r="6"
                    fill={strokeColor}
                    fillOpacity="0.22"
                  />
                  <circle
                    cx={hoveredCoord.x}
                    cy={hoveredCoord.y}
                    r="3.5"
                    fill={strokeColor}
                    stroke="#FBF9F4"
                    strokeWidth="1.5"
                  />
                </g>
              )}
            </svg>

            {/* Range High / Low Pills */}
            <div className="mt-2 flex items-center justify-between text-[11px] font-medium text-[#655F56]">
              <span className="font-mono-num">
                Low {formatTokenPrice(metrics.minP * fx, currency)}
              </span>
              <span className="font-mono-num">
                High {formatTokenPrice(metrics.maxP * fx, currency)}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
