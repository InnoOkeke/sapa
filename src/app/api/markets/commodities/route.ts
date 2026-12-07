import { NextResponse } from "next/server";
import { getLiveSolanaCommodities } from "@/lib/server/coingecko";

export async function GET() {
  try {
    const commodities = await getLiveSolanaCommodities();
    return NextResponse.json({
      updatedAt: new Date().toISOString(),
      commodities,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load Solana tokenized commodities.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
