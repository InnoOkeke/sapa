"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck, Star, Wallet } from "lucide-react";
import type { TradeAssetTarget } from "@/components/markets/AssetTradeModal";
import type { WalletHolding, WatchlistEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

export function WatchlistTabSection({
  walletAddress,
  watchlist,
  holdingsByMint,
  togglingMint,
  onToggleStar,
  onSelectTab,
  onOpenTrade,
  toPrice,
}: {
  walletAddress: string;
  watchlist: WatchlistEntry[];
  holdingsByMint: Map<string, WalletHolding>;
  togglingMint: string | null;
  onToggleStar: (item: {
    mint: string;
    kind: "token" | "stock" | "commodity";
    symbol: string;
    name: string;
    imageUrl: string | null;
  }) => Promise<void>;
  onSelectTab: (tab: "tokens" | "stocks") => void;
  onOpenTrade: (asset: TradeAssetTarget, side: "buy" | "sell") => void;
  toPrice: (usd: number | null | undefined) => string;
}) {
  const router = useRouter();

  return (
    <section className="sapa-card overflow-hidden">
      {!walletAddress ? (
        <div className="p-8 text-center">
          <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EAE2D3] text-[#1B4332]">
            <Wallet className="h-5 w-5" />
          </div>
          <h2 className="font-display mt-3 text-lg font-bold text-[#181613]">
            Connect wallet to view your Watchlist
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#655F56]">
            Your starred tokens, stocks, and commodities are saved to your wallet in
            Postgres so they follow you across devices.
          </p>
        </div>
      ) : watchlist.length === 0 ? (
        <div className="p-8 text-center">
          <Star className="mx-auto h-8 w-8 fill-[#F4C95D]/50 text-[#D99B16]" />
          <h2 className="font-display mt-3 text-lg font-bold text-[#181613]">
            Your Watchlist is empty
          </h2>
          <p className="mt-1 text-xs text-[#655F56]">
            Tap the star icon on any Token, Stock, or Commodity to keep an eye on it here.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => onSelectTab("tokens")}
              className="sapa-btn-primary px-4 py-2 text-xs"
            >
              Browse Tokens
            </button>
            <button
              type="button"
              onClick={() => onSelectTab("stocks")}
              className="sapa-btn-secondary px-4 py-2 text-xs"
            >
              Browse Stocks
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,0.85fr)_auto] items-center gap-2 border-b border-[#E5DEC9] bg-[#EAE2D3]/45 px-3 py-2.5 text-[11px] font-bold text-[#655F56] sm:px-5">
            <span>Asset</span>
            <span className="text-right">Price / 24h</span>
            <span className="text-right">Action</span>
          </div>
          <div className="divide-y divide-[#E5DEC9]/70">
            {watchlist.map((w) => {
              const held = holdingsByMint.get(w.mint) || null;
              const targetAsset: TradeAssetTarget = {
                mint: w.mint,
                symbol: w.symbol,
                name: w.name,
                imageUrl: w.imageUrl,
                decimals: w.decimals,
                priceUsd: w.priceUsd,
                kindLabel: w.kind === "commodity" ? "Commodity" : "Stock",
              };

              return (
                <div
                  key={w.id}
                  onClick={() =>
                    router.push(`/markets/${encodeURIComponent(w.mint)}?kind=${w.kind}`)
                  }
                  className="grid cursor-pointer grid-cols-[minmax(0,1.4fr)_minmax(0,0.85fr)_auto] items-center gap-2 px-3 py-3 transition hover:bg-[#F4EFE6]/70 sm:px-5"
                >
                  <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                    <button
                      type="button"
                      disabled={togglingMint === w.mint}
                      aria-label={`Remove ${w.symbol} from watchlist`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void onToggleStar({
                          mint: w.mint,
                          kind: w.kind,
                          symbol: w.symbol,
                          name: w.name,
                          imageUrl: w.imageUrl,
                        });
                      }}
                      className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-[#EAE2D3]"
                    >
                      <Star className="h-4 w-4 fill-[#F4C95D] text-[#D99B16]" />
                    </button>

                    {w.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={w.imageUrl}
                        alt={w.symbol}
                        className="h-9 w-9 shrink-0 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] object-cover"
                      />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EAE2D3] text-[11px] font-bold text-[#181613]">
                        {w.symbol.slice(0, 3)}
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-extrabold text-[#181613] sm:text-sm">
                          {w.symbol}
                        </span>
                        <span className="rounded-full bg-[#EAE2D3] px-1.5 py-0.5 text-[9px] font-bold capitalize text-[#655F56]">
                          {w.kind}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-[#655F56]">{w.name}</p>
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="font-mono-num text-xs font-bold text-[#181613] sm:text-sm">
                      {toPrice(w.priceUsd)}
                    </p>
                    <span
                      className={cn(
                        "font-mono-num text-[11px] font-bold",
                        w.change24hPct === null
                          ? "text-[#655F56]"
                          : w.change24hPct >= 0
                          ? "text-[#156141]"
                          : "text-[#A62626]"
                      )}
                    >
                      {w.change24hPct !== null
                        ? `${w.change24hPct >= 0 ? "+" : ""}${w.change24hPct.toFixed(2)}%`
                        : "—"}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center justify-end gap-1.5">
                    {w.kind === "token" ? (
                      <Link
                        href={`/guard?mint=${encodeURIComponent(w.mint)}`}
                        onClick={(e) => e.stopPropagation()}
                        className="sapa-btn-primary min-h-[32px] px-3 py-1 text-[11px]"
                      >
                        <ShieldCheck className="h-3 w-3" />
                        Swap
                      </Link>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenTrade(targetAsset, "buy");
                          }}
                          className="sapa-btn-primary min-h-[32px] px-3 py-1 text-[11px]"
                        >
                          Buy
                        </button>
                        {held && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenTrade(targetAsset, "sell");
                            }}
                            className="inline-flex min-h-[32px] cursor-pointer items-center justify-center rounded-full border border-[#C84B31]/35 bg-[#F7E2E0] px-3 py-1 text-[11px] font-bold text-[#C84B31] transition hover:bg-[#C84B31] hover:text-[#FBF9F4]"
                          >
                            Sell
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
