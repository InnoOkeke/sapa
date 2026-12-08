"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Flame, Star, TrendingDown, TrendingUp } from "lucide-react";
import type { TradeAssetTarget } from "@/components/markets/AssetTradeModal";
import { formatCompactUsd, formatTokenPrice, type FiatCurrencyCode } from "@/lib/currencies";
import type { MarketMoverItem, MarketMoversResponse, MoverDuration } from "@/lib/types";
import { cn } from "@/lib/utils";

const DURATIONS: Array<{ key: MoverDuration; label: string }> = [
  { key: "1h", label: "1H" },
  { key: "24h", label: "24H" },
  { key: "7d", label: "7D" },
];

function MoverRow({
  item,
  direction,
  currency,
  fx,
  starred,
  toggling,
  onToggleStar,
  onBuy,
}: {
  item: MarketMoverItem;
  direction: "gainer" | "loser";
  currency: FiatCurrencyCode;
  fx: number;
  starred: boolean;
  toggling: boolean;
  onToggleStar: (item: {
    mint: string;
    symbol: string;
    name: string;
    imageUrl: string | null;
    kind: "token";
  }) => void;
  onBuy: (asset: TradeAssetTarget) => void;
}) {
  const positive = direction === "gainer";
  const safeFx = fx > 0 ? fx : 1;

  return (
    <div className="flex items-center justify-between gap-2.5 px-3.5 py-3 transition hover:bg-[#F4EFE6]/70 sm:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          disabled={toggling}
          aria-label={starred ? `Remove ${item.symbol} from watchlist` : `Star ${item.symbol}`}
          onClick={() =>
            onToggleStar({
              mint: item.mint,
              kind: "token",
              symbol: item.symbol,
              name: item.name,
              imageUrl: item.imageUrl,
            })
          }
          className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#655F56] transition hover:bg-[#EAE2D3]"
        >
          <Star
            className={cn(
              "h-4 w-4",
              starred ? "fill-[#F4C95D] text-[#D99B16]" : "text-[#655F56]/70"
            )}
          />
        </button>

        <Link
          href={`/markets/${encodeURIComponent(item.mint)}?kind=token`}
          className="flex min-w-0 flex-1 items-center gap-2.5"
        >
          {item.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.imageUrl}
              alt={item.symbol}
              className="h-9 w-9 shrink-0 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] object-cover"
            />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-[11px] font-bold text-[#181613]">
              {item.symbol.slice(0, 3)}
            </div>
          )}

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-extrabold text-[#181613] sm:text-sm">
                {item.symbol}
              </span>
              {item.marketCapRank !== null && (
                <span className="font-mono-num shrink-0 rounded-full bg-[#EAE2D3] px-1.5 py-0.5 text-[10px] font-bold text-[#655F56]">
                  #{item.marketCapRank}
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-[#655F56]">{item.name}</p>
          </div>
        </Link>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <div className="text-right">
          <p className="font-mono-num text-xs font-bold text-[#181613]">
            {formatTokenPrice(item.priceUsd * safeFx, currency)}
          </p>
          <div className="mt-0.5 flex items-center justify-end gap-1.5">
            {item.volume24hUsd !== null && (
              <span className="font-mono-num hidden text-[10px] text-[#655F56] sm:inline">
                {formatCompactUsd(item.volume24hUsd)} vol
              </span>
            )}
            <span
              className={cn(
                "font-mono-num rounded-full px-2 py-0.5 text-[10px] font-extrabold",
                positive
                  ? "bg-[#E3F1E9] text-[#156141]"
                  : "bg-[#F7E2E0] text-[#A62626]"
              )}
            >
              {item.changePct >= 0 ? "+" : ""}
              {item.changePct.toFixed(1)}%
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            onBuy({
              mint: item.mint,
              symbol: item.symbol,
              name: item.name,
              imageUrl: item.imageUrl,
              decimals: 6,
              priceUsd: item.priceUsd,
              kindLabel: "Solana Token",
            })
          }
          className="cursor-pointer rounded-full bg-[#1B4332] px-3 py-1.5 text-[11px] font-bold text-[#FBF9F4] transition hover:bg-[#245742]"
        >
          Buy
        </button>
      </div>
    </div>
  );
}

/**
 * Displays CoinGecko market-wide top gainers & losers filtered to tradable Solana mints.
 */
export function MarketMoversPanel({
  duration,
  onDurationChange,
  movers,
  loading,
  error,
  searchQuery,
  currency,
  fx,
  starredMints,
  togglingMint,
  onToggleStar,
  onBuy,
}: {
  duration: MoverDuration;
  onDurationChange: (d: MoverDuration) => void;
  movers: MarketMoversResponse | null;
  loading: boolean;
  error: string | null;
  searchQuery: string;
  currency: FiatCurrencyCode;
  fx: number;
  starredMints: Set<string>;
  togglingMint: string | null;
  onToggleStar: (item: {
    mint: string;
    symbol: string;
    name: string;
    imageUrl: string | null;
    kind: "token";
  }) => void;
  onBuy: (asset: TradeAssetTarget) => void;
}) {
  const [mobileSide, setMobileSide] = useState<"gainers" | "losers">("gainers");

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filterRows = (rows: MarketMoverItem[]) =>
      !q
        ? rows
        : rows.filter(
            (r) =>
              r.symbol.toLowerCase().includes(q) ||
              r.name.toLowerCase().includes(q) ||
              r.mint.toLowerCase().includes(q)
          );
    return {
      gainers: filterRows(movers?.gainers || []),
      losers: filterRows(movers?.losers || []),
    };
  }, [movers?.gainers, movers?.losers, searchQuery]);

  return (
    <div className="space-y-4">
      <div className="sapa-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2 text-xs font-bold text-[#181613]">
          <Flame className="h-4 w-4 text-[#C84B31]" />
          <span>Solana Market Movers · CoinGecko Top Gainers &amp; Losers</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] p-1">
            {DURATIONS.map((d) => (
              <button
                key={d.key}
                type="button"
                onClick={() => onDurationChange(d.key)}
                className={cn(
                  "font-mono-num cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition",
                  duration === d.key
                    ? "bg-[#1B4332] text-[#FBF9F4]"
                    : "text-[#655F56] hover:text-[#181613]"
                )}
              >
                {d.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] p-1 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileSide("gainers")}
              className={cn(
                "cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition",
                mobileSide === "gainers"
                  ? "bg-[#156141] text-[#FBF9F4]"
                  : "text-[#655F56]"
              )}
            >
              Gainers
            </button>
            <button
              type="button"
              onClick={() => setMobileSide("losers")}
              className={cn(
                "cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition",
                mobileSide === "losers"
                  ? "bg-[#A62626] text-[#FBF9F4]"
                  : "text-[#655F56]"
              )}
            >
              Losers
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl bg-[#F7E2E0] p-4 text-xs font-semibold text-[#A62626]">
          {error}
        </div>
      )}

      {loading && !movers ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="sapa-card h-64 animate-pulse" />
          <div className="sapa-card h-64 animate-pulse" />
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Top Gainers */}
          <section
            className={cn(
              "sapa-card overflow-hidden",
              mobileSide === "losers" && "hidden lg:block"
            )}
          >
            <div className="flex items-center justify-between border-b border-[#E5DEC9] bg-[#E3F1E9]/60 px-4 py-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[#156141]">
                <TrendingUp className="h-4 w-4" />
                Top Solana Gainers ({duration.toUpperCase()})
              </span>
              <span className="font-mono-num text-[11px] font-bold text-[#156141]">
                {filtered.gainers.length} tokens
              </span>
            </div>

            {filtered.gainers.length === 0 ? (
              <p className="p-6 text-center text-xs text-[#655F56]">
                No Solana gainers matched your filter.
              </p>
            ) : (
              <div className="divide-y divide-[#E5DEC9]/70">
                {filtered.gainers.map((item) => (
                  <MoverRow
                    key={item.mint}
                    item={item}
                    direction="gainer"
                    currency={currency}
                    fx={fx}
                    starred={starredMints.has(item.mint)}
                    toggling={togglingMint === item.mint}
                    onToggleStar={onToggleStar}
                    onBuy={onBuy}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Top Losers */}
          <section
            className={cn(
              "sapa-card overflow-hidden",
              mobileSide === "gainers" && "hidden lg:block"
            )}
          >
            <div className="flex items-center justify-between border-b border-[#E5DEC9] bg-[#F7E2E0]/60 px-4 py-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[#A62626]">
                <TrendingDown className="h-4 w-4" />
                Top Solana Losers ({duration.toUpperCase()})
              </span>
              <span className="font-mono-num text-[11px] font-bold text-[#A62626]">
                {filtered.losers.length} tokens
              </span>
            </div>

            {filtered.losers.length === 0 ? (
              <p className="p-6 text-center text-xs text-[#655F56]">
                No Solana losers matched your filter.
              </p>
            ) : (
              <div className="divide-y divide-[#E5DEC9]/70">
                {filtered.losers.map((item) => (
                  <MoverRow
                    key={item.mint}
                    item={item}
                    direction="loser"
                    currency={currency}
                    fx={fx}
                    starred={starredMints.has(item.mint)}
                    toggling={togglingMint === item.mint}
                    onToggleStar={onToggleStar}
                    onBuy={onBuy}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
