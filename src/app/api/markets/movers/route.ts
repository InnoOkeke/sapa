import { NextResponse } from "next/server";
import { parseMoverDuration } from "@/lib/market-movers";
import { cacheHeaders } from "@/lib/server/cache";
import { getSolanaMarketMoversCached } from "@/lib/server/coingecko";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";

export async function GET(req: Request) {
  const rl = await checkRateLimit(req, "markets_movers", 60, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  const url = new URL(req.url);
  const duration = parseMoverDuration(url.searchParams.get("duration"));

  try {
    const { data, cacheStatus } = await getSolanaMarketMoversCached(duration);
    return NextResponse.json(data, {
      headers: cacheHeaders(120, 240, cacheStatus),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load Solana market movers.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
