import { NextResponse } from "next/server";
import { cacheHeaders } from "@/lib/server/cache";
import { getAssetFullDetailCached } from "@/lib/server/coingecko";
import { isValidSolanaAddress } from "@/lib/server/solana";
import type { AssetKind } from "@/lib/types";

export async function GET(
  req: Request,
  context: { params: Promise<{ mint: string }> }
) {
  const { mint } = await context.params;
  if (!isValidSolanaAddress(mint)) {
    return NextResponse.json({ error: "Invalid Solana token mint address." }, { status: 400 });
  }

  const { searchParams } = new URL(req.url);
  const rawKind = (searchParams.get("kind") || "").trim();
  const hintKind: AssetKind | undefined =
    rawKind === "stock" || rawKind === "commodity" || rawKind === "token"
      ? rawKind
      : undefined;

  try {
    const { data, cacheStatus } = await getAssetFullDetailCached(mint, hintKind);
    return NextResponse.json(data, {
      headers: cacheHeaders(60, 180, cacheStatus),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load Solana asset details.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
