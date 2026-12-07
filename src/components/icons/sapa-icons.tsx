import React from "react";

interface IconProps {
  className?: string;
}

/**
 * Minimal geometric SAPA monogram inside a Deep Forest Green squircle.
 */
export function SapaMarkIcon({ className = "h-8 w-8" }: IconProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="18" fill="#1B4332" />
      <path
        d="M42 18H27A7 7 0 0 0 27 32H37A7 7 0 0 1 37 46H22"
        stroke="#FBF9F4"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Clean horizontal SAPA wordmark pairing the geometric mark and playful display type.
 */
export function SapaWordmark({
  className = "",
  light = false,
}: {
  className?: string;
  light?: boolean;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 select-none sm:gap-2.5 ${className}`}>
      <SapaMarkIcon className="h-7 w-7 shrink-0 sm:h-8 sm:w-8" />
      <span
        className={`font-display text-[1.2rem] font-extrabold tracking-tight lowercase sm:text-[1.45rem] ${
          light ? "text-[#FBF9F4]" : "text-[#181613]"
        }`}
      >
        sapa
        <span className={light ? "text-[#F4C95D]" : "text-[#1B4332]"}>.</span>
      </span>
    </span>
  );
}

/**
 * Compliant CoinGecko attribution pill linking to coingecko.com.
 */
export function CoinGeckoBadge({ className = "" }: { className?: string }) {
  return (
    <a
      href="https://www.coingecko.com"
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-2 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] px-3.5 py-1.5 text-xs font-medium text-[#655F56] transition hover:border-[#1B4332]/40 hover:text-[#181613] ${className}`}
    >
      <span
        className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#8DC63F] text-[10px] font-bold text-[#181613]"
        aria-hidden="true"
      >
        G
      </span>
      <span>Market data by CoinGecko</span>
    </a>
  );
}
