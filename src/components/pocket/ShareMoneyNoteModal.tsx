"use client";

import { useCallback, useMemo, useState } from "react";
import { Check, Copy, Download, Eye, EyeOff, Share2, Sparkles, X } from "lucide-react";
import { formatFiat, type FiatCurrencyCode } from "@/lib/currencies";
import { buildDailyMoneyNoteText, computeAllocationPcts } from "@/lib/portfolio-stats";
import type { WalletSummaryResponse } from "@/lib/types";
import { cn, shortenAddress } from "@/lib/utils";

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  ctx.fill();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): number {
  const words = text.split(/\s+/);
  let line = "";
  let currentY = y;
  let linesDrawn = 0;

  for (let i = 0; i < words.length; i++) {
    const candidate = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(candidate).width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      linesDrawn++;
      currentY += lineHeight;
      line = words[i];
      if (linesDrawn >= maxLines - 1) break;
    } else {
      line = candidate;
    }
  }
  if (line && linesDrawn < maxLines) {
    ctx.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

async function renderNoteCardToBlob(params: {
  dateLabel: string;
  walletLabel: string;
  headline: string;
  details: string;
  valueLabel: string;
  moveLabel: string;
  positiveMove: boolean;
  topMoverLabel: string;
  swapsLabel: string;
  pnlLabel: string;
  stocksPct: number;
  stablePct: number;
  cryptoPct: number;
}): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // Background Warm Beige
  ctx.fillStyle = "#F4EFE6";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Outer Editorial Card
  ctx.fillStyle = "#FBF9F4";
  fillRoundedRect(ctx, 44, 40, 1112, 595, 32);
  ctx.strokeStyle = "#E5DEC9";
  ctx.lineWidth = 3;
  ctx.stroke();

  // Header Brand Pill
  ctx.fillStyle = "#1B4332";
  fillRoundedRect(ctx, 88, 82, 260, 40, 20);
  ctx.fillStyle = "#FBF9F4";
  ctx.font = "700 16px system-ui, -apple-system, sans-serif";
  ctx.fillText("SAPA · DAILY MONEY NOTE", 108, 108);

  // Date & Wallet label
  ctx.fillStyle = "#655F56";
  ctx.font = "600 18px system-ui, -apple-system, sans-serif";
  const metaText = `${params.dateLabel}  ·  ${params.walletLabel}`;
  const metaWidth = ctx.measureText(metaText).width;
  ctx.fillText(metaText, 1112 - metaWidth, 108);

  // Headline
  ctx.fillStyle = "#181613";
  ctx.font = "800 34px system-ui, -apple-system, sans-serif";
  const afterHeadlineY = wrapCanvasText(ctx, params.headline, 88, 175, 1024, 42, 2);

  // Big Total + 24h Move Badge
  ctx.fillStyle = "#181613";
  ctx.font = "800 54px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(params.valueLabel, 88, afterHeadlineY + 48);

  const badgeBg = params.positiveMove ? "#E3F1E9" : "#F7E2E0";
  const badgeFg = params.positiveMove ? "#156141" : "#A62626";
  ctx.font = "700 22px ui-monospace, SFMono-Regular, Menlo, monospace";
  const moveWidth = ctx.measureText(params.moveLabel).width + 36;
  ctx.fillStyle = badgeBg;
  fillRoundedRect(ctx, 88, afterHeadlineY + 72, Math.min(540, moveWidth), 42, 21);
  ctx.fillStyle = badgeFg;
  ctx.fillText(params.moveLabel, 106, afterHeadlineY + 100);

  // Details paragraph
  ctx.fillStyle = "#655F56";
  ctx.font = "500 21px system-ui, -apple-system, sans-serif";
  wrapCanvasText(ctx, params.details, 88, afterHeadlineY + 150, 1024, 30, 2);

  // Allocation Bar
  const barY = 446;
  const barW = 1024;
  ctx.fillStyle = "#EAE2D3";
  fillRoundedRect(ctx, 88, barY, barW, 14, 7);
  const stocksW = (barW * params.stocksPct) / 100;
  const stableW = (barW * params.stablePct) / 100;
  if (stocksW > 0) {
    ctx.fillStyle = "#1B4332";
    fillRoundedRect(ctx, 88, barY, stocksW, 14, 7);
  }
  if (stableW > 0) {
    ctx.fillStyle = "#3E6B55";
    ctx.fillRect(88 + stocksW, barY, stableW, 14);
  }
  ctx.fillStyle = "#655F56";
  ctx.font = "600 16px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    `Mix: Stocks & RWAs ${params.stocksPct}% · Cash ${params.stablePct}% · Crypto ${params.cryptoPct}%`,
    88,
    barY - 12
  );

  // Bottom 3 metric boxes
  const boxY = 486;
  const boxW = 326;
  const boxes = [
    { label: "Top 24h Mover", val: params.topMoverLabel },
    { label: "Swaps / 24h", val: params.swapsLabel },
    { label: "Unrealized PnL", val: params.pnlLabel },
  ];
  boxes.forEach((b, idx) => {
    const bx = 88 + idx * (boxW + 23);
    ctx.fillStyle = "#F4EFE6";
    fillRoundedRect(ctx, bx, boxY, boxW, 96, 18);
    ctx.fillStyle = "#655F56";
    ctx.font = "600 15px system-ui, -apple-system, sans-serif";
    ctx.fillText(b.label, bx + 20, boxY + 32);
    ctx.fillStyle = "#181613";
    ctx.font = "700 22px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(b.val, bx + 20, boxY + 68);
  });

  // Footer
  ctx.fillStyle = "#655F56";
  ctx.font = "600 15px system-ui, -apple-system, sans-serif";
  ctx.fillText("Solana Mainnet · CoinGecko Live Data · sapa.inno-okeke.workers.dev", 88, 616);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

export function ShareMoneyNoteModal({
  open,
  onClose,
  summary,
  currency,
  fx,
}: {
  open: boolean;
  onClose: () => void;
  summary: WalletSummaryResponse;
  currency: FiatCurrencyCode;
  fx: number;
}) {
  const [hideBalances, setHideBalances] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const dateLabel = useMemo(
    () =>
      new Date(summary.updatedAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
    [summary.updatedAt]
  );

  const toFiat = useCallback((usd: number) => formatFiat(usd * fx, currency), [currency, fx]);

  const alloc = useMemo(
    () =>
      computeAllocationPcts(
        summary.totalUsd,
        summary.stocksUsd,
        summary.stableUsd,
        summary.cryptoUsd
      ),
    [summary.cryptoUsd, summary.stableUsd, summary.stocksUsd, summary.totalUsd]
  );

  const noteText = useMemo(
    () =>
      buildDailyMoneyNoteText({
        dateLabel,
        headline: summary.dailyDigest.headline,
        details: summary.dailyDigest.details,
        totalUsd: summary.totalUsd,
        stocksUsd: summary.stocksUsd,
        stableUsd: summary.stableUsd,
        cryptoUsd: summary.cryptoUsd,
        change24hUsd: summary.dailyDigest.change24hUsd,
        change24hPct: summary.dailyDigest.change24hPct,
        realizedUsd: summary.pnl.realizedUsd,
        unrealizedUsd: summary.pnl.unrealizedUsd,
        tradesLast24h: summary.dailyDigest.tradesLast24h,
        topMoverSymbol: summary.dailyDigest.topMoverSymbol,
        topMoverChange24hPct: summary.dailyDigest.topMoverChange24hPct,
        currencyCode: currency,
        formatAmount: toFiat,
        hideBalances,
      }),
    [currency, dateLabel, hideBalances, summary, toFiat]
  );

  const displayDetails =
    hideBalances && summary.dailyDigest.details.includes("$")
      ? `Pocket mix: Stocks & RWAs ${alloc.stocksPct}% · Cash ${alloc.stablePct}% · Crypto ${alloc.cryptoPct}%`
      : summary.dailyDigest.details;

  const pctMoveLabel =
    summary.dailyDigest.change24hPct !== null
      ? `${summary.dailyDigest.change24hPct >= 0 ? "+" : ""}${summary.dailyDigest.change24hPct.toFixed(2)}%`
      : "0.00%";

  const moveLabel = hideBalances
    ? `24h Move: ${pctMoveLabel}`
    : `${summary.dailyDigest.change24hUsd >= 0 ? "+" : ""}${toFiat(summary.dailyDigest.change24hUsd)} (${pctMoveLabel})`;

  const topMoverLabel =
    summary.dailyDigest.topMoverSymbol && summary.dailyDigest.topMoverChange24hPct !== null
      ? `${summary.dailyDigest.topMoverSymbol} ${
          summary.dailyDigest.topMoverChange24hPct >= 0 ? "+" : ""
        }${summary.dailyDigest.topMoverChange24hPct.toFixed(2)}%`
      : "None";

  const pnlLabel = hideBalances
    ? "Hidden"
    : `${summary.pnl.unrealizedUsd >= 0 ? "+" : ""}${toFiat(summary.pnl.unrealizedUsd)}`;

  const buildBlob = useCallback(async () => {
    return renderNoteCardToBlob({
      dateLabel,
      walletLabel: hideBalances ? "Private Wallet" : shortenAddress(summary.walletAddress, 4),
      headline: summary.dailyDigest.headline,
      details: displayDetails,
      valueLabel: hideBalances ? "••••••" : toFiat(summary.totalUsd),
      moveLabel,
      positiveMove: summary.dailyDigest.change24hUsd >= 0,
      topMoverLabel,
      swapsLabel: `${summary.dailyDigest.tradesLast24h} ${
        summary.dailyDigest.tradesLast24h === 1 ? "swap" : "swaps"
      }`,
      pnlLabel,
      stocksPct: alloc.stocksPct,
      stablePct: alloc.stablePct,
      cryptoPct: alloc.cryptoPct,
    });
  }, [
    alloc.cryptoPct,
    alloc.stablePct,
    alloc.stocksPct,
    dateLabel,
    displayDetails,
    hideBalances,
    moveLabel,
    pnlLabel,
    summary.dailyDigest.change24hUsd,
    summary.dailyDigest.headline,
    summary.dailyDigest.tradesLast24h,
    summary.totalUsd,
    summary.walletAddress,
    toFiat,
    topMoverLabel,
  ]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(noteText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadPng = async () => {
    setDownloading(true);
    try {
      const blob = await buildBlob();
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const dayStamp = new Date(summary.updatedAt).toISOString().slice(0, 10);
      link.href = url;
      link.download = `sapa-money-note-${dayStamp}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  };

  const handleShare = async () => {
    setSharing(true);
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        const blob = await buildBlob();
        const file = blob
          ? new File([blob], "sapa-daily-money-note.png", { type: "image/png" })
          : null;
        if (file && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: "SAPA Daily Money Note",
            text: noteText,
            files: [file],
          });
          return;
        }
        await navigator.share({
          title: "SAPA Daily Money Note",
          text: noteText,
        });
        return;
      }
      await handleCopy();
    } catch {
      // User cancelled or share unsupported; fall back silently
    } finally {
      setSharing(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181613]/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Share Daily Money Note"
    >
      <div className="sapa-card w-full max-w-lg overflow-hidden p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#1B4332]" />
            <h2 className="font-display text-lg font-bold text-[#181613]">
              Share Daily Money Note
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#E5DEC9] bg-[#F4EFE6] text-[#655F56] hover:text-[#181613]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Privacy Toggle */}
        <button
          type="button"
          onClick={() => setHideBalances((v) => !v)}
          className={cn(
            "mt-4 inline-flex w-full cursor-pointer items-center justify-between rounded-2xl border px-3.5 py-2.5 text-xs font-semibold transition",
            hideBalances
              ? "border-[#1B4332]/40 bg-[#E3F1E9]/70 text-[#156141]"
              : "border-[#E5DEC9] bg-[#F4EFE6]/70 text-[#655F56] hover:text-[#181613]"
          )}
        >
          <span className="inline-flex items-center gap-2">
            {hideBalances ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            Hide exact amounts (share % only)
          </span>
          <span className="font-mono-num rounded-full bg-[#FBF9F4] px-2.5 py-0.5 text-[11px] font-bold text-[#181613]">
            {hideBalances ? "Private" : "Full"}
          </span>
        </button>

        {/* Live Card Preview */}
        <div className="mt-4 rounded-3xl border border-[#E5DEC9] bg-[#F4EFE6] p-5">
          <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider">
            <span className="rounded-full bg-[#1B4332] px-2.5 py-1 text-[#FBF9F4]">
              SAPA · Daily Note
            </span>
            <span className="font-mono-num text-[#655F56]">
              {dateLabel} · {hideBalances ? "Private" : shortenAddress(summary.walletAddress, 4)}
            </span>
          </div>

          <h3 className="font-display mt-3 text-base font-extrabold text-[#181613]">
            {summary.dailyDigest.headline}
          </h3>

          <div className="mt-2 flex flex-wrap items-baseline gap-2.5">
            <span className="font-display font-mono-num text-2xl font-extrabold text-[#181613]">
              {hideBalances ? "••••••" : toFiat(summary.totalUsd)}
            </span>
            <span
              className={cn(
                "font-mono-num rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                summary.dailyDigest.change24hUsd >= 0
                  ? "bg-[#E3F1E9] text-[#156141]"
                  : "bg-[#F7E2E0] text-[#A62626]"
              )}
            >
              {moveLabel}
            </span>
          </div>

          <p className="mt-2 text-xs leading-relaxed text-[#655F56]">{displayDetails}</p>

          {/* Allocation progress bar */}
          <div className="mt-4">
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#EAE2D3]">
              {alloc.stocksPct > 0 && (
                <div className="bg-[#1B4332]" style={{ width: `${alloc.stocksPct}%` }} />
              )}
              {alloc.stablePct > 0 && (
                <div className="bg-[#3E6B55]" style={{ width: `${alloc.stablePct}%` }} />
              )}
              {alloc.cryptoPct > 0 && (
                <div className="bg-[#C2A878]" style={{ width: `${alloc.cryptoPct}%` }} />
              )}
            </div>
            <p className="font-mono-num mt-1.5 text-[10px] font-semibold text-[#655F56]">
              Stocks &amp; RWAs {alloc.stocksPct}% · Cash {alloc.stablePct}% · Crypto{" "}
              {alloc.cryptoPct}%
            </p>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-[#FBF9F4] p-2.5">
              <p className="text-[10px] font-medium text-[#655F56]">Top Mover</p>
              <p className="font-mono-num truncate text-xs font-bold text-[#181613]">
                {topMoverLabel}
              </p>
            </div>
            <div className="rounded-xl bg-[#FBF9F4] p-2.5">
              <p className="text-[10px] font-medium text-[#655F56]">Swaps / 24h</p>
              <p className="font-mono-num text-xs font-bold text-[#181613]">
                {summary.dailyDigest.tradesLast24h}
              </p>
            </div>
            <div className="rounded-xl bg-[#FBF9F4] p-2.5">
              <p className="text-[10px] font-medium text-[#655F56]">Unrealized</p>
              <p className="font-mono-num truncate text-xs font-bold text-[#181613]">
                {pnlLabel}
              </p>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="mt-5 grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => void handleShare()}
            disabled={sharing}
            className="sapa-btn-primary px-3 py-2.5 text-xs disabled:opacity-60"
          >
            <Share2 className="h-3.5 w-3.5" />
            {sharing ? "Sharing..." : "Share"}
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="sapa-btn-secondary px-3 py-2.5 text-xs"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#156141]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy Text"}
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            disabled={downloading}
            className="sapa-btn-secondary px-3 py-2.5 text-xs disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            {downloading ? "Saving..." : "Save PNG"}
          </button>
        </div>
      </div>
    </div>
  );
}
