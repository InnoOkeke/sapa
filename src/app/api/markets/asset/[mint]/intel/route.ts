import { NextResponse } from "next/server";
import { cacheHeaders } from "@/lib/server/cache";
import { getTokenOnchainIntelCached } from "@/lib/server/coingecko";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import { isValidSolanaAddress } from "@/lib/server/solana";

export async function GET(
  req: Request,
  context: { params: Promise<{ mint: string }> }
) {
  const rl = await checkRateLimit(req, "asset_intel", 40, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  const { mint } = await context.params;
  if (!isValidSolanaAddress(mint)) {
    return NextResponse.json({ error: "Invalid Solana token mint." }, { status: 400 });
  }

  try {
    const { data, cacheStatus } = await getTokenOnchainIntelCached(mint);
    return NextResponse.json(data, {
      headers: cacheHeaders(180, 360, cacheStatus),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load onchain token intelligence.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
