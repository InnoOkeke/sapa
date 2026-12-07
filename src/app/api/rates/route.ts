import { NextResponse } from "next/server";
import { getMultiFiatRates } from "@/lib/server/coingecko";

export async function GET() {
  try {
    const rates = await getMultiFiatRates();
    return NextResponse.json(rates);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch CoinGecko rates.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
