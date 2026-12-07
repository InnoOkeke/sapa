import { NextResponse } from "next/server";
import { cacheHeaders } from "@/lib/server/cache";
import { getAssetChartCached } from "@/lib/server/coingecko";
import { isValidSolanaAddress } from "@/lib/server/solana";
import type { ChartRangeKey } from "@/lib/types";

const VALID_RANGES = new Set<ChartRangeKey>(["1h", "24h", "7d", "30d", "90d"]);

export async function GET(
  req: Request,
  context: { params: Promise<{ mint: string }> }
) {
  const { mint } = await context.params;
  if (!isValidSolanaAddress(mint)) {
    return NextResponse.json({ error: "Invalid Solana token mint address." }, { status: 400 });
  }

  const { searchParams } = new URL(req.url);
  const rawRange = (searchParams.get("range") || "24h").trim() as ChartRangeKey;
  const range: ChartRangeKey = VALID_RANGES.has(rawRange) ? rawRange : "24h";
  const poolHint = searchParams.get("pool") || null;
  const coinIdHint = searchParams.get("coinId") || null;

  try {
    const { data, cacheStatus } = await getAssetChartCached(mint, range, poolHint, coinIdHint);
    return NextResponse.json(data, {
      headers: cacheHeaders(60, range === "1h" || range === "24h" ? 120 : 300, cacheStatus),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load historical chart data.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
