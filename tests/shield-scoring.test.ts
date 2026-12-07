import assert from "node:assert/strict";
import test from "node:test";
import { compareShieldHistory, computeShieldScore } from "../src/lib/shield-scoring.ts";
import type { ShieldSellSimulation } from "../src/lib/types.ts";

const CLEAN_SELL: ShieldSellSimulation = {
  tested: true,
  canSell: true,
  roundTripLossPct: 0.4,
  status: "good",
  summary: "Verified sellable.",
};

test("scores healthy renounced, liquid, sellable token as SAFE >= 80", () => {
  const res = computeShieldScore({
    isHoneypot: "no",
    mintAuthority: "no",
    freezeAuthority: "no",
    liquidityUsd: 250_000,
    top10HolderPct: 30,
    poolAgeDays: 90,
    recentSellVolumeSharePct: 48,
    sellSimulation: CLEAN_SELL,
  });

  assert.equal(res.verdict, "SAFE");
  assert.equal(res.riskScore >= 85, true);
});

test("forces AVOID when live sell simulation detects no sell route (honeypot)", () => {
  const res = computeShieldScore({
    isHoneypot: "no",
    mintAuthority: "no",
    freezeAuthority: "no",
    liquidityUsd: 500_000,
    top10HolderPct: 20,
    poolAgeDays: 120,
    recentSellVolumeSharePct: 10,
    sellSimulation: {
      tested: true,
      canSell: false,
      roundTripLossPct: null,
      status: "bad",
      summary: "No reverse sell route.",
    },
  });

  assert.equal(res.verdict, "AVOID");
  assert.match(res.verdictSummary, /NO working sell route/i);
});

test("forces AVOID when round-trip buy/sell loses over 15%", () => {
  const res = computeShieldScore({
    isHoneypot: "no",
    mintAuthority: "no",
    freezeAuthority: "no",
    liquidityUsd: 200_000,
    top10HolderPct: 25,
    poolAgeDays: 60,
    recentSellVolumeSharePct: 40,
    sellSimulation: {
      tested: true,
      canSell: true,
      roundTripLossPct: 24.5,
      status: "bad",
      summary: "High exit tax.",
    },
  });

  assert.equal(res.verdict, "AVOID");
  assert.match(res.verdictSummary, /24\.5%/);
});

test("flags CAUTION when mint authority is active or round-trip spread is 8%", () => {
  const mintActive = computeShieldScore({
    isHoneypot: "no",
    mintAuthority: "yes",
    freezeAuthority: "no",
    liquidityUsd: 300_000,
    top10HolderPct: 30,
    poolAgeDays: 60,
    recentSellVolumeSharePct: 50,
    sellSimulation: CLEAN_SELL,
  });
  assert.equal(mintActive.verdict, "CAUTION");

  const moderateLoss = computeShieldScore({
    isHoneypot: "no",
    mintAuthority: "no",
    freezeAuthority: "no",
    liquidityUsd: 300_000,
    top10HolderPct: 30,
    poolAgeDays: 60,
    recentSellVolumeSharePct: 50,
    sellSimulation: {
      tested: true,
      canSell: true,
      roundTripLossPct: 8.2,
      status: "warn",
      summary: "Moderate spread.",
    },
  });
  assert.equal(moderateLoss.verdict, "CAUTION");
});

test("compareShieldHistory detects first_scan, worsened, improved and unchanged", () => {
  const first = compareShieldHistory("SAFE", 92, null, 0);
  assert.equal(first.trend, "first_scan");

  const worseVerdict = compareShieldHistory(
    "AVOID",
    35,
    { verdict: "SAFE", riskScore: 90, scannedAt: "2026-12-07T10:00:00Z" },
    2
  );
  assert.equal(worseVerdict.trend, "worsened");

  const worseScore = compareShieldHistory(
    "CAUTION",
    55,
    { verdict: "CAUTION", riskScore: 75, scannedAt: "2026-12-07T10:00:00Z" },
    2
  );
  assert.equal(worseScore.trend, "worsened");

  const improved = compareShieldHistory(
    "SAFE",
    90,
    { verdict: "CAUTION", riskScore: 68, scannedAt: "2026-12-07T10:00:00Z" },
    3
  );
  assert.equal(improved.trend, "improved");

  const unchanged = compareShieldHistory(
    "SAFE",
    90,
    { verdict: "SAFE", riskScore: 92, scannedAt: "2026-12-07T10:00:00Z" },
    4
  );
  assert.equal(unchanged.trend, "unchanged");
  assert.equal(unchanged.scanCount, 4);
});
