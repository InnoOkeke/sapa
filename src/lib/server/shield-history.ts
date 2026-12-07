import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { shieldScans } from "@/db/schema";
import { compareShieldHistory } from "@/lib/shield-scoring";
import type { ShieldVerdict, TokenShieldReport } from "@/lib/types";

const HISTORY_THROTTLE_MS = 15 * 60 * 1000;

function parseVerdict(raw: string): ShieldVerdict {
  if (raw === "AVOID" || raw === "CAUTION") return raw;
  return "SAFE";
}

/**
 * Compare a live TokenShieldReport against the latest historical scan stored in Neon
 * and record a new snapshot when first seen, verdict/score shifts, or after 15 minutes.
 */
export async function attachAndRecordShieldHistory(
  report: TokenShieldReport
): Promise<TokenShieldReport> {
  try {
    const db = getDb();
    const [latestRows, countRows] = await Promise.all([
      db
        .select()
        .from(shieldScans)
        .where(eq(shieldScans.mint, report.mint))
        .orderBy(desc(shieldScans.scannedAt))
        .limit(1),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(shieldScans)
        .where(eq(shieldScans.mint, report.mint)),
    ]);

    const latest = latestRows[0] ?? null;
    const scanCount = Number(countRows[0]?.count ?? 0);

    const history = compareShieldHistory(
      report.verdict,
      report.riskScore,
      latest
        ? {
            verdict: parseVerdict(latest.verdict),
            riskScore: latest.riskScore,
            scannedAt: latest.scannedAt.toISOString(),
          }
        : null,
      scanCount
    );

    const isStale =
      !latest || Date.now() - latest.scannedAt.getTime() >= HISTORY_THROTTLE_MS;
    const shifted =
      !latest ||
      latest.verdict !== report.verdict ||
      Math.abs(latest.riskScore - report.riskScore) >= 5;

    if (isStale || shifted) {
      await db.insert(shieldScans).values({
        mint: report.mint,
        symbol: report.symbol,
        verdict: report.verdict,
        riskScore: report.riskScore,
        liquidityUsd: report.liquidityUsd,
        canSell: report.sellSimulation.canSell,
        roundTripLossPct: report.sellSimulation.roundTripLossPct,
      });
    }

    return {
      ...report,
      history,
    };
  } catch {
    return {
      ...report,
      history: {
        previousVerdict: null,
        previousRiskScore: null,
        previousScannedAt: null,
        trend: "first_scan",
        scanCount: 0,
      },
    };
  }
}
