"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { cn } from "@/lib/utils";

/**
 * Custom Warm-Beige fiat currency selector with generous spacing between the
 * symbol/code label and dropdown chevron.
 */
export function CurrencySelector() {
  const { currency, currencyMeta, setCurrency } = useCurrency();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={`Local currency ${currencyMeta.name}`}
        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[#DDD4C0] bg-[#FBF9F4] pl-1.5 pr-2 text-xs font-semibold text-[#181613] shadow-[0_1px_4px_rgba(24,22,19,0.05)] transition hover:border-[#1B4332]/45 hover:bg-[#EFE9DC] sm:h-10 sm:gap-3 sm:pl-2.5 sm:pr-3.5"
      >
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[#EAE2D3] px-1.5 text-[11px] font-bold text-[#181613]">
            {currencyMeta.symbol}
          </span>
          <span className="font-mono-num hidden font-bold tracking-tight sm:inline">
            {currency}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-[#655F56] transition-transform duration-150",
            open && "rotate-180"
          )}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Choose local currency"
          className="absolute right-0 z-50 mt-2 w-56 max-w-[calc(100vw-24px)] rounded-3xl border border-[#E5DEC9] bg-[#FBF9F4] p-1.5 shadow-[0_14px_34px_rgba(24,22,19,0.12)]"
        >
          {SUPPORTED_CURRENCIES.map((item) => {
            const active = item.code === currency;
            return (
              <button
                key={item.code}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  setCurrency(item.code);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl px-3 py-2 text-left text-xs transition",
                  active
                    ? "bg-[#E3F1E9] font-bold text-[#1B4332]"
                    : "font-medium text-[#181613] hover:bg-[#EAE2D3]/70"
                )}
              >
                <span className="flex items-center gap-2.5">
                  <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[#EAE2D3] px-1.5 text-[11px] font-bold text-[#181613]">
                    {item.symbol}
                  </span>
                  <span>
                    <span className="font-mono-num font-bold">{item.code}</span>
                    <span className="ml-1.5 text-[11px] text-[#655F56]">{item.name}</span>
                  </span>
                </span>
                {active && <Check className="h-3.5 w-3.5 shrink-0 text-[#156141]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
