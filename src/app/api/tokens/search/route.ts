import { NextResponse } from "next/server";
import { cacheHeaders } from "@/lib/server/cache";
import { searchSolanaTokens } from "@/lib/server/coingecko";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";

export async function GET(req: Request) {
  const rl = await checkRateLimit(req, "tokens_search", 30, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") || "").trim();
  if (query.length < 2) {
    return NextResponse.json({ results: [] });
  }

  try {
    const results = await searchSolanaTokens(query);
    return NextResponse.json(
      { results },
      { headers: cacheHeaders(30, 60, "MISS") }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Search failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
