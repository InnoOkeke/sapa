import { NextResponse } from "next/server";
import { getLiveSolanaTokenizedStocks } from "@/lib/server/coingecko";

export async function GET() {
  try {
    const stocks = await getLiveSolanaTokenizedStocks();
    return NextResponse.json({
      updatedAt: new Date().toISOString(),
      stocks,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load live Solana tokenized stocks.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
