import { NextResponse } from "next/server";
import { searchSolanaTokens } from "@/lib/server/coingecko";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") || "").trim();
  if (query.length < 2) {
    return NextResponse.json({ results: [] });
  }

  try {
    const results = await searchSolanaTokens(query);
    return NextResponse.json({ results });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Search failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
