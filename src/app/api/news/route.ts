import { NextResponse } from "next/server";
import { cacheHeaders } from "@/lib/server/cache";
import { getCryptoNewsCached } from "@/lib/server/coingecko";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const perPage = Number(searchParams.get("perPage") || "8");
  const limit = Number.isFinite(perPage) ? Math.min(20, Math.max(1, perPage)) : 8;

  try {
    const { data: articles, cacheStatus } = await getCryptoNewsCached(limit);
    return NextResponse.json(
      {
        updatedAt: new Date().toISOString(),
        articles,
      },
      {
        headers: cacheHeaders(180, 600, cacheStatus),
      }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load CoinGecko news.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
