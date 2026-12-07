import { NextResponse } from "next/server";
import { cacheHeaders } from "@/lib/server/cache";
import { getMultiFiatRatesCached } from "@/lib/server/coingecko";

export async function GET() {
  try {
    const { data, cacheStatus } = await getMultiFiatRatesCached();
    return NextResponse.json(data, {
      headers: cacheHeaders(60, 120, cacheStatus),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch CoinGecko rates.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
