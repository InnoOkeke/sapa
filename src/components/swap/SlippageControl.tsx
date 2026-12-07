"use client";

import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

const SLIPPAGE_STORAGE_KEY = "sapa.slippageBps";
const PRESETS_BPS = [50, 100, 300] as const;

export function readSavedSlippageBps(): number {
  if (typeof window === "undefined") return 100;
  try {
    const raw = Number(window.localStorage.getItem(SLIPPAGE_STORAGE_KEY));
    if (Number.isInteger(raw) && raw >= 10 && raw <= 500) {
      return raw;
    }
  } catch {
    // Ignore storage access errors
  }
  return 100;
}

export function saveSlippageBps(bps: number): void {
  if (typeof window === "undefined") return;
  try {
    const clamped = Math.max(10, Math.min(500, Math.round(bps)));
    window.localStorage.setItem(SLIPPAGE_STORAGE_KEY, String(clamped));
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Compact slippage selector (0.5%, 1.0%, 3.0%, or custom 0.1%-5.0%) persisted per browser.
 */
export function SlippageControl({
  valueBps,
  onChangeBps,
  disabled,
}: {
  valueBps: number;
  onChangeBps: (nextBps: number) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [customPct, setCustomPct] = useState(() => (valueBps / 100).toString());

  const applyBps = (next: number) => {
    const clamped = Math.max(10, Math.min(500, Math.round(next)));
    saveSlippageBps(clamped);
    setCustomPct((clamped / 100).toString());
    onChangeBps(clamped);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px]">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          disabled={disabled}
          className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-[#655F56] transition hover:text-[#1B4332] disabled:opacity-50"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Max Slippage:</span>
          <span className="font-mono-num font-bold text-[#181613]">
            {(valueBps / 100).toFixed(valueBps % 10 === 0 ? 1 : 2)}%
          </span>
          <span className="text-[10px] font-bold text-[#1B4332]">
            {open ? "Done" : "Edit"}
          </span>
        </button>
        <span className="text-[10px] font-medium text-[#655F56]">
          Dynamic route guard on
        </span>
      </div>

      {open && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6] p-2">
          {PRESETS_BPS.map((bps) => (
            <button
              key={bps}
              type="button"
              disabled={disabled}
              onClick={() => applyBps(bps)}
              className={cn(
                "font-mono-num cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition",
                valueBps === bps
                  ? "bg-[#1B4332] text-[#FBF9F4]"
                  : "border border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56] hover:text-[#181613]"
              )}
            >
              {(bps / 100).toFixed(1)}%
            </button>
          ))}
          <div className="ml-auto flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] px-2.5 py-1">
            <input
              type="number"
              step="0.1"
              min="0.1"
              max="5"
              aria-label="Custom slippage percent"
              value={customPct}
              disabled={disabled}
              onChange={(e) => {
                setCustomPct(e.target.value);
                const pct = Number(e.target.value);
                if (Number.isFinite(pct) && pct >= 0.1 && pct <= 5) {
                  applyBps(pct * 100);
                }
              }}
              className="font-mono-num w-12 bg-transparent text-right text-[11px] font-bold text-[#181613] outline-none"
            />
            <span className="text-[11px] font-bold text-[#655F56]">%</span>
          </div>
        </div>
      )}
    </div>
  );
}
