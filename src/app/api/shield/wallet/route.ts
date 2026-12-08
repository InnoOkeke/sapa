import { NextResponse } from "next/server";
import { getTokenSafetyAudit, getTokensMultiMetadata } from "@/lib/server/coingecko";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import { attachAndRecordShieldHistory } from "@/lib/server/shield-history";
import {
  USDC_MINT,
  WSOL_MINT,
  getWalletBalances,
  getWalletHygieneOnchain,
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
    let hygieneError: string | null = null;
    const [rawBalances, initialHygiene] = await Promise.all([
      getWalletBalances(address),
      getWalletHygieneOnchain(address).catch((err) => {
        const rawMsg = err instanceof Error ? err.message : "Failed to query Solana token accounts.";
        hygieneError = /blocked|personal token|403|429|Too Many Requests|API key/i.test(rawMsg)
          ? "Current Solana RPC blocks indexed account scans. Set SOLANA_RPC_URL to a free indexed RPC (e.g. Helius, Alchemy, or QuickNode) to enable live Reclaim SOL & Token Approvals."
          : rawMsg;
        return null;
      }),
    ]);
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

    let hygiene = initialHygiene;
    if (hygiene && (hygiene.closeableAccounts.length > 0 || hygiene.approvals.length > 0)) {
      const uniqueMints = Array.from(
        new Set([
          ...hygiene.closeableAccounts.map((a) => a.mint),
          ...hygiene.approvals.map((a) => a.mint),
        ])
      ).slice(0, 25);

      const metaMap =
        uniqueMints.length > 0
          ? await getTokensMultiMetadata(uniqueMints).catch(() => ({}))
          : {};
      const scannedMetaByMint = new Map(items.map((item) => [item.mint, item] as const));

      const enrich = <
        T extends {
          mint: string;
          symbol: string | null;
          name: string | null;
          imageUrl: string | null;
        },
      >(
        row: T
      ): T => {
        const scanned = scannedMetaByMint.get(row.mint);
        const multi = (metaMap as Record<string, { symbol?: string; name?: string; imageUrl?: string | null }>)[row.mint];
        return {
          ...row,
          symbol: row.symbol || scanned?.symbol || multi?.symbol || null,
          name: row.name || scanned?.name || multi?.name || null,
          imageUrl: row.imageUrl || scanned?.imageUrl || multi?.imageUrl || null,
        };
      };

      hygiene = {
        ...hygiene,
        closeableAccounts: hygiene.closeableAccounts.map(enrich),
        approvals: hygiene.approvals.map(enrich),
      };
    }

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
      hygiene,
      hygieneError,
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
