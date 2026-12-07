import { NextResponse } from "next/server";
import { cacheHeaders } from "@/lib/server/cache";
import { getLiveSolanaCommoditiesCached } from "@/lib/server/coingecko";

export async function GET() {
  try {
    const { data: commodities, cacheStatus } = await getLiveSolanaCommoditiesCached();
    return NextResponse.json(
      {
        updatedAt: new Date().toISOString(),
        commodities,
      },
      {
        headers: cacheHeaders(120, 300, cacheStatus),
      }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load Solana tokenized commodities.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
