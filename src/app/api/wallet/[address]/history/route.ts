import { NextResponse } from "next/server";
import { and, asc, eq, gte } from "drizzle-orm";
import { getDb } from "@/db";
import { portfolioSnapshots } from "@/db/schema";
import {
  computePortfolioHistoryStats,
  downsampleHistoryPoints,
  getRangeCutoffMs,
  parsePortfolioRange,
  type PortfolioHistoryPoint,
  type PortfolioHistoryResponse,
} from "@/lib/portfolio-stats";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import { isValidSolanaAddress } from "@/lib/server/solana";

export async function GET(
  req: Request,
  context: { params: Promise<{ address: string }> }
) {
  const rl = await checkRateLimit(req, "wallet_history", 60, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  const { address } = await context.params;
  if (!isValidSolanaAddress(address)) {
    return NextResponse.json({ error: "Invalid Solana wallet address." }, { status: 400 });
  }

  const url = new URL(req.url);
  const range = parsePortfolioRange(url.searchParams.get("range"));
  const cutoffDate = new Date(getRangeCutoffMs(range));

  try {
    const db = getDb();
    const rows = await db
      .select({
        totalUsd: portfolioSnapshots.totalUsd,
        stocksUsd: portfolioSnapshots.stocksUsd,
        cryptoUsd: portfolioSnapshots.cryptoUsd,
        stableUsd: portfolioSnapshots.stableUsd,
        createdAt: portfolioSnapshots.createdAt,
      })
      .from(portfolioSnapshots)
      .where(
        and(
          eq(portfolioSnapshots.walletAddress, address),
          gte(portfolioSnapshots.createdAt, cutoffDate)
        )
      )
      .orderBy(asc(portfolioSnapshots.createdAt))
      .limit(750);

    const rawPoints: PortfolioHistoryPoint[] = rows.map((row) => ({
      timestamp: row.createdAt.toISOString(),
      totalUsd: Number(row.totalUsd) || 0,
      stocksUsd: Number(row.stocksUsd) || 0,
      cryptoUsd: Number(row.cryptoUsd) || 0,
      stableUsd: Number(row.stableUsd) || 0,
    }));

    const points = downsampleHistoryPoints(rawPoints, 120);
    const stats = computePortfolioHistoryStats(points);

    const payload: PortfolioHistoryResponse = {
      walletAddress: address,
      range,
      points,
      firstUsd: stats.firstUsd,
      latestUsd: stats.latestUsd,
      changeUsd: stats.changeUsd,
      changePct: stats.changePct,
      highUsd: stats.highUsd,
      lowUsd: stats.lowUsd,
      snapshotCount: rawPoints.length,
    };

    return NextResponse.json(payload);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load portfolio snapshot history.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
