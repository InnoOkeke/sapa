import { NextResponse } from "next/server";
import { getCryptoNews } from "@/lib/server/coingecko";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const perPage = Number(searchParams.get("perPage") || "8");
  const limit = Number.isFinite(perPage) ? Math.min(20, Math.max(1, perPage)) : 8;

  try {
    const articles = await getCryptoNews(limit);
    return NextResponse.json({
      updatedAt: new Date().toISOString(),
      articles,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load CoinGecko news.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
