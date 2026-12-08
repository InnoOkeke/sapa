import { NextResponse } from "next/server";
import { cacheHeaders } from "@/lib/server/cache";
import { getSolanaMarketTokensCached } from "@/lib/server/coingecko";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawMode = (searchParams.get("mode") || "trending").trim();
  const mode =
    rawMode === "top_traded"
      ? "top_traded"
      : rawMode === "new_pools"
      ? "new_pools"
      : rawMode === "safe_gems"
      ? "safe_gems"
      : "trending";

  try {
    const { data: tokens, cacheStatus } = await getSolanaMarketTokensCached(mode);
    const headers =
      mode === "new_pools"
        ? cacheHeaders(30, 60, cacheStatus)
        : cacheHeaders(60, 120, cacheStatus);
    return NextResponse.json(
      {
        updatedAt: new Date().toISOString(),
        mode,
        tokens,
      },
      {
        headers,
      }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load Solana market tokens.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
