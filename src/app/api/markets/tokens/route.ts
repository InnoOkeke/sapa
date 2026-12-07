import { NextResponse } from "next/server";
import { getSolanaMarketTokens } from "@/lib/server/coingecko";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawMode = (searchParams.get("mode") || "trending").trim();
  const mode = rawMode === "top_traded" ? "top_traded" : "trending";

  try {
    const tokens = await getSolanaMarketTokens(mode);
    return NextResponse.json({
      updatedAt: new Date().toISOString(),
      mode,
      tokens,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load Solana market tokens.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
