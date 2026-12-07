"use client";

import { useRouter } from "next/navigation";
import { BadgeCheck, Star } from "lucide-react";
import { formatCompactUsd } from "@/lib/currencies";
import { cn, formatCompactAge } from "@/lib/utils";

export interface GlobalSolanaSearchResult {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  verified: boolean;
  poolName: string;
  poolCreatedAt: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
}

export function GlobalTokenSearchPanel({
  trimmedQuery,
  searchingGlobal,
  globalSearchQueryDone,
  globalResults,
  starredMints,
  togglingMint,
  onToggleStar,
  toPrice,
}: {
  trimmedQuery: string;
  searchingGlobal: boolean;
  globalSearchQueryDone: string;
  globalResults: GlobalSolanaSearchResult[];
  starredMints: Set<string>;
  togglingMint: string | null;
  onToggleStar: (item: {
    mint: string;
    kind: "token" | "stock" | "commodity";
    symbol: string;
    name: string;
    imageUrl: string | null;
  }) => Promise<void>;
  toPrice: (usd: number | null | undefined) => string;
}) {
  const router = useRouter();

  return (
    <section className="sapa-card overflow-hidden border-[#1B4332]/25">
      <div className="flex items-center justify-between border-b border-[#E5DEC9] bg-[#E3F1E9]/45 px-3 py-2 text-[11px] font-bold text-[#1B4332] sm:px-5">
        <span>All Solana Tokens (CoinGecko Search)</span>
        <span className="font-mono-num">
          {searchingGlobal && globalSearchQueryDone !== trimmedQuery
            ? "Searching..."
            : `${globalResults.length} found`}
        </span>
      </div>

      {searchingGlobal && globalSearchQueryDone !== trimmedQuery && globalResults.length === 0 ? (
        <div className="space-y-2 p-4">
          <div className="h-11 animate-pulse rounded-xl bg-[#EAE2D3]/60" />
          <div className="h-11 animate-pulse rounded-xl bg-[#EAE2D3]/60" />
        </div>
      ) : globalResults.length === 0 && globalSearchQueryDone === trimmedQuery ? (
        <p className="p-4 text-center text-xs text-[#655F56]">
          No CoinGecko-indexed Solana tokens matched &ldquo;{trimmedQuery}&rdquo;. Paste
          the exact mint address to inspect any newly launched pool.
        </p>
      ) : (
        <div className="divide-y divide-[#E5DEC9]/70">
          {globalResults.map((r) => {
            const starred = starredMints.has(r.mint);
            return (
              <div
                key={`search-${r.mint}`}
                onClick={() =>
                  router.push(`/markets/${encodeURIComponent(r.mint)}?kind=token`)
                }
                className="grid cursor-pointer grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,0.85fr)] items-center gap-2 px-3 py-2.5 transition hover:bg-[#F4EFE6]/70 sm:px-5"
              >
                <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                  <button
                    type="button"
                    disabled={togglingMint === r.mint}
                    aria-label={starred ? `Remove ${r.symbol} from watchlist` : `Star ${r.symbol}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void onToggleStar({
                        mint: r.mint,
                        kind: "token",
                        symbol: r.symbol,
                        name: r.name,
                        imageUrl: r.imageUrl,
                      });
                    }}
                    className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#655F56] transition hover:bg-[#EAE2D3]"
                  >
                    <Star
                      className={cn(
                        "h-4 w-4",
                        starred ? "fill-[#F4C95D] text-[#D99B16]" : "text-[#655F56]/70"
                      )}
                    />
                  </button>

                  {r.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={r.imageUrl}
                      alt={r.symbol}
                      className="h-8 w-8 shrink-0 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] object-cover"
                    />
                  ) : (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-[10px] font-bold text-[#181613]">
                      {r.symbol.slice(0, 3)}
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="truncate text-xs font-extrabold text-[#181613] sm:text-sm">
                        {r.symbol}
                      </span>
                      {r.verified && (
                        <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#156141]" />
                      )}
                    </div>
                    <p className="truncate text-[11px] text-[#655F56]">
                      {r.name}
                      {r.poolCreatedAt ? ` · ${formatCompactAge(r.poolCreatedAt)}` : ""}
                    </p>
                  </div>
                </div>

                <div className="text-right">
                  <p className="font-mono-num text-xs font-bold text-[#181613] sm:text-sm">
                    {toPrice(r.priceUsd)}
                  </p>
                  <span
                    className={cn(
                      "font-mono-num text-[11px] font-bold",
                      r.priceChange24hPct === null
                        ? "text-[#655F56]"
                        : r.priceChange24hPct >= 0
                        ? "text-[#156141]"
                        : "text-[#A62626]"
                    )}
                  >
                    {r.priceChange24hPct !== null
                      ? `${r.priceChange24hPct >= 0 ? "+" : ""}${r.priceChange24hPct.toFixed(2)}%`
                      : "—"}
                  </span>
                </div>

                <div className="text-right">
                  <p className="font-mono-num text-xs font-bold text-[#181613] sm:text-sm">
                    {r.volume24hUsd !== null ? formatCompactUsd(r.volume24hUsd) : "—"}
                  </p>
                  <p className="font-mono-num text-[11px] text-[#655F56]">
                    {r.liquidityUsd !== null ? formatCompactUsd(r.liquidityUsd) : "—"}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
