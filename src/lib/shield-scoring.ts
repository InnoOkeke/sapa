import type {
  ShieldHistorySummary,
  ShieldSellSimulation,
  ShieldVerdict,
} from "./types.ts";

export const WHY_IT_MATTERS_BY_KEY: Record<string, string> = {
  sell_simulation:
    "Why this matters: Honeypot tokens let you buy normally on DEXs but block selling or charge massive hidden transfer taxes when you try to cash out.",
  mint_authority:
    "Why this matters: Active mint authority lets the deployer print unlimited new tokens and dump them into the pool, diluting every holder overnight.",
  freeze_authority:
    "Why this matters: Freeze authority lets the creator lock individual wallets from transferring or selling tokens — effectively trapping your funds.",
  liquidity:
    "Why this matters: Thin DEX liquidity means even a modest sell order will lose a huge percentage to price impact or fail outright.",
  holders:
    "Why this matters: If a handful of unvested wallets control most of the supply, a single exit can crash the token price cleanly below your entry.",
  pool_age:
    "Why this matters: Brand-new pools have the highest rug-pull rate, whereas older pools have survived real market volume and scrutiny.",
  sell_pressure:
    "Why this matters: One-sided sell volume indicates heavy distribution or early insiders unloading into retail buyers.",
};

export interface ShieldScoreInput {
  isHoneypot: string;
  mintAuthority: string;
  freezeAuthority: string;
  liquidityUsd: number | null;
  top10HolderPct: number | null;
  poolAgeDays: number | null;
  recentSellVolumeSharePct: number | null;
  sellSimulation: ShieldSellSimulation;
}

export interface ShieldScoreResult {
  riskScore: number;
  verdict: ShieldVerdict;
  verdictTitle: string;
  verdictSummary: string;
}

/**
 * Compute deterministic 0-100 Safety Score (100 = safest) and plain-English verdict.
 */
export function computeShieldScore(input: ShieldScoreInput): ShieldScoreResult {
  let score = 100;

  // Sell simulation / honeypot checks (up to -45)
  if (input.isHoneypot === "yes" || input.sellSimulation.canSell === false) {
    score -= 45;
  } else if (
    input.sellSimulation.roundTripLossPct !== null &&
    input.sellSimulation.roundTripLossPct > 15
  ) {
    score -= 40;
  } else if (
    input.sellSimulation.roundTripLossPct !== null &&
    input.sellSimulation.roundTripLossPct > 5
  ) {
    score -= 15;
  } else if (input.sellSimulation.canSell === null) {
    score -= 8;
  }

  // Authorities (up to -35 freeze, -18 mint)
  if (input.freezeAuthority === "yes") score -= 35;
  else if (input.freezeAuthority !== "no") score -= 5;

  if (input.mintAuthority === "yes") score -= 18;
  else if (input.mintAuthority !== "no") score -= 5;

  // Liquidity depth (up to -35)
  if (input.liquidityUsd === null) score -= 35;
  else if (input.liquidityUsd < 15_000) score -= 32;
  else if (input.liquidityUsd < 100_000) score -= 14;

  // Holder concentration (up to -15)
  if (input.top10HolderPct !== null) {
    if (input.top10HolderPct > 70) score -= 15;
    else if (input.top10HolderPct > 45) score -= 7;
  } else {
    score -= 3;
  }

  // Pool age (up to -12)
  if (input.poolAgeDays !== null) {
    if (input.poolAgeDays < 3) score -= 12;
    else if (input.poolAgeDays < 30) score -= 5;
  } else {
    score -= 3;
  }

  // Recent sell pressure (up to -10)
  if (input.recentSellVolumeSharePct !== null) {
    if (input.recentSellVolumeSharePct > 80) score -= 10;
    else if (input.recentSellVolumeSharePct > 65) score -= 5;
  }

  const riskScore = Math.max(0, Math.min(100, Math.round(score)));

  const severeExitCost =
    input.sellSimulation.roundTripLossPct !== null &&
    input.sellSimulation.roundTripLossPct > 15;
  const moderateExitCost =
    input.sellSimulation.roundTripLossPct !== null &&
    input.sellSimulation.roundTripLossPct > 5;

  const isAvoid =
    input.isHoneypot === "yes" ||
    input.freezeAuthority === "yes" ||
    input.sellSimulation.canSell === false ||
    severeExitCost ||
    input.liquidityUsd === null ||
    input.liquidityUsd < 15_000 ||
    riskScore < 45;

  if (isAvoid) {
    const verdictSummary =
      input.sellSimulation.canSell === false
        ? "Jupiter found NO working sell route back to SOL — high honeypot or exit-trap risk."
        : severeExitCost
        ? `Round-trip buy/sell simulation lost ${input.sellSimulation.roundTripLossPct?.toFixed(
            1
          )}% — likely hidden transfer fee or extreme slippage.`
        : input.freezeAuthority === "yes"
        ? "Creator still holds freeze authority and could lock your wallet from selling."
        : "Liquidity is too thin or missing on Solana DEXs to exit safely.";

    return {
      riskScore,
      verdict: "AVOID",
      verdictTitle: "High risk — think twice before swapping",
      verdictSummary,
    };
  }

  const isCaution =
    input.mintAuthority === "yes" ||
    (input.liquidityUsd !== null && input.liquidityUsd < 100_000) ||
    (input.top10HolderPct !== null && input.top10HolderPct > 65) ||
    (input.poolAgeDays !== null && input.poolAgeDays < 7) ||
    (input.recentSellVolumeSharePct !== null && input.recentSellVolumeSharePct > 75) ||
    moderateExitCost ||
    riskScore < 75;

  if (isCaution) {
    const verdictSummary = moderateExitCost
      ? `Round-trip sell test passes, though estimated exit cost is ${input.sellSimulation.roundTripLossPct?.toFixed(
          1
        )}%. Review slippage and pool depth before sizing up.`
      : "No hard block detected, but check holder concentration, mint authority, or pool depth before sizing up.";

    return {
      riskScore,
      verdict: "CAUTION",
      verdictTitle: "Proceed with caution",
      verdictSummary,
    };
  }

  return {
    riskScore,
    verdict: "SAFE",
    verdictTitle: "Looks healthy to swap",
    verdictSummary:
      "Mint and freeze authorities are disabled, exit liquidity is solid, and Jupiter verified a clean sell route.",
  };
}

const VERDICT_RANK: Record<ShieldVerdict, number> = {
  SAFE: 0,
  CAUTION: 1,
  AVOID: 2,
};

/**
 * Compare current Shield audit against the latest historical scan from Neon.
 */
export function compareShieldHistory(
  currentVerdict: ShieldVerdict,
  currentScore: number,
  previous: {
    verdict: ShieldVerdict;
    riskScore: number;
    scannedAt: string;
  } | null,
  scanCount: number
): ShieldHistorySummary {
  if (!previous) {
    return {
      previousVerdict: null,
      previousRiskScore: null,
      previousScannedAt: null,
      trend: "first_scan",
      scanCount: 0,
    };
  }

  let trend: ShieldHistorySummary["trend"] = "unchanged";
  const prevRank = VERDICT_RANK[previous.verdict];
  const currRank = VERDICT_RANK[currentVerdict];

  if (currRank > prevRank || currentScore <= previous.riskScore - 15) {
    trend = "worsened";
  } else if (currRank < prevRank || currentScore >= previous.riskScore + 15) {
    trend = "improved";
  }

  return {
    previousVerdict: previous.verdict,
    previousRiskScore: previous.riskScore,
    previousScannedAt: previous.scannedAt,
    trend,
    scanCount,
  };
}
