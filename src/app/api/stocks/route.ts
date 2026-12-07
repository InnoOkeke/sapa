import { NextResponse } from "next/server";
import { cacheHeaders } from "@/lib/server/cache";
import { getLiveSolanaTokenizedStocksCached } from "@/lib/server/coingecko";

export async function GET() {
  try {
    const { data: stocks, cacheStatus } = await getLiveSolanaTokenizedStocksCached();
    return NextResponse.json(
      {
        updatedAt: new Date().toISOString(),
        stocks,
      },
      {
        headers: cacheHeaders(120, 300, cacheStatus),
      }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load live Solana tokenized stocks.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
