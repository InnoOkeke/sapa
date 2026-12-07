import { NextResponse } from "next/server";
import { getTokenSafetyAudit } from "@/lib/server/coingecko";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import { attachAndRecordShieldHistory } from "@/lib/server/shield-history";
import {
  USDC_MINT,
  WSOL_MINT,
  getWalletBalances,
  isValidSolanaAddress,
} from "@/lib/server/solana";
import type {
  ShieldVerdict,
  WalletShieldScanItem,
  WalletShieldScanResponse,
} from "@/lib/types";

const BASE_SAFE_MINTS = new Set<string>([
  WSOL_MINT,
  USDC_MINT,
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
]);

const VERDICT_SORT_WEIGHT: Record<ShieldVerdict, number> = {
  AVOID: 0,
  CAUTION: 1,
  SAFE: 2,
};

export async function GET(req: Request) {
  const rl = await checkRateLimit(req, "shield_wallet", 12, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  const { searchParams } = new URL(req.url);
  const address = (searchParams.get("address") || "").trim();
  if (!isValidSolanaAddress(address)) {
    return NextResponse.json(
      { error: "Valid Solana wallet address is required." },
      { status: 400 }
    );
  }

  try {
    const rawBalances = await getWalletBalances(address);
    const baseAssets = rawBalances.filter((b) => BASE_SAFE_MINTS.has(b.mint));
    const candidates = rawBalances
      .filter((b) => !BASE_SAFE_MINTS.has(b.mint) && b.uiAmount > 0)
      .slice(0, 8);

    const items: WalletShieldScanItem[] = [];

    for (let i = 0; i < candidates.length; i += 3) {
      const batch = candidates.slice(i, i + 3);
      const settled = await Promise.allSettled(
        batch.map(async (b) => {
          const audit = await attachAndRecordShieldHistory(
            await getTokenSafetyAudit(b.mint)
          );
          const valueUsd =
            audit.priceUsd !== null ? b.uiAmount * audit.priceUsd : null;
          return {
            mint: b.mint,
            symbol: audit.symbol,
            name: audit.name,
            imageUrl: audit.imageUrl,
            uiAmount: b.uiAmount,
            valueUsd,
            riskScore: audit.riskScore,
            verdict: audit.verdict,
            verdictTitle: audit.verdictTitle,
            canSell: audit.sellSimulation.canSell,
            roundTripLossPct: audit.sellSimulation.roundTripLossPct,
            liquidityUsd: audit.liquidityUsd,
            history: audit.history,
          } satisfies WalletShieldScanItem;
        })
      );

      for (const res of settled) {
        if (res.status === "fulfilled") {
          items.push(res.value);
        }
      }
    }

    items.sort((a, b) => {
      const diff = VERDICT_SORT_WEIGHT[a.verdict] - VERDICT_SORT_WEIGHT[b.verdict];
      if (diff !== 0) return diff;
      return a.riskScore - b.riskScore;
    });

    const avoidCount = items.filter((i) => i.verdict === "AVOID").length;
    const cautionCount = items.filter((i) => i.verdict === "CAUTION").length;
    const safeCount = items.filter((i) => i.verdict === "SAFE").length;
    const worsenedCount = items.filter((i) => i.history?.trend === "worsened").length;

    const overallStatus: ShieldVerdict =
      avoidCount > 0 ? "AVOID" : cautionCount > 0 ? "CAUTION" : "SAFE";

    const payload: WalletShieldScanResponse = {
      walletAddress: address,
      scannedAt: new Date().toISOString(),
      scannedCount: items.length,
      skippedBaseAssetsCount: baseAssets.length,
      avoidCount,
      cautionCount,
      safeCount,
      worsenedCount,
      overallStatus,
      items,
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to scan Solana wallet tokens.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
