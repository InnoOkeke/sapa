import assert from "node:assert/strict";
import test from "node:test";
import { buildSolanaMoversList, parseMoverDuration } from "../src/lib/market-movers.ts";

test("parseMoverDuration accepts 1h, 24h, 7d and defaults invalid inputs to 24h", () => {
  assert.equal(parseMoverDuration("1h"), "1h");
  assert.equal(parseMoverDuration("24h"), "24h");
  assert.equal(parseMoverDuration("7d"), "7d");
  assert.equal(parseMoverDuration("30d"), "24h");
  assert.equal(parseMoverDuration(null), "24h");
});

test("buildSolanaMoversList filters to Solana mints, merges volume-gated fallback, deduplicates, and sorts", () => {
  const solMap: Record<string, string> = {
    jup: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    bonk: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    lowvol: "LowVo11111111111111111111111111111111111111",
    ore: "oreoU2P8bN6jkk3jbaiVxYnG1dCXcYxwhwyK9jSybcp",
  };

  const primaryRaw = {
    top_gainers: [
      {
        id: "eth-only",
        symbol: "ethx",
        name: "Not On Solana",
        usd: 10,
        usd_24h_vol: 5_000_000,
        usd_1h_change: 90,
      },
      {
        id: "jup",
        symbol: "jup",
        name: "Jupiter",
        market_cap_rank: 65,
        usd: 0.85,
        usd_24h_vol: 120_000_000,
        usd_1h_change: 14.5,
      },
    ],
    top_losers: [
      {
        id: "ore",
        symbol: "ore",
        name: "ORE",
        market_cap_rank: 412,
        usd: 12.4,
        usd_24h_vol: 800_000,
        usd_1h_change: -11.2,
      },
    ],
  };

  const fallbackRaw = {
    top_gainers: [
      {
        id: "jup",
        symbol: "jup",
        name: "Jupiter Duplicate",
        usd: 0.85,
        usd_24h_vol: 120_000_000,
        usd_1h_change: 14.5,
      },
      {
        id: "lowvol",
        symbol: "low",
        name: "Illiquid Token",
        usd: 0.01,
        usd_24h_vol: 12_000,
        usd_1h_change: 400,
      },
      {
        id: "bonk",
        symbol: "bonk",
        name: "Bonk",
        market_cap_rank: 52,
        usd: 0.00003,
        usd_24h_vol: 250_000_000,
        usd_1h_change: 22.8,
      },
    ],
    top_losers: [],
  };

  const res = buildSolanaMoversList({
    primaryRaw,
    fallbackRaw,
    solanaMintByCoinId: solMap,
    duration: "1h",
    minFallbackVolumeUsd: 50_000,
    limit: 5,
  });

  assert.equal(res.gainers.length, 2);
  assert.equal(res.gainers[0].symbol, "BONK");
  assert.equal(res.gainers[0].changePct, 22.8);
  assert.equal(res.gainers[1].symbol, "JUP");
  assert.equal(res.losers.length, 1);
  assert.equal(res.losers[0].symbol, "ORE");
  assert.equal(res.losers[0].changePct, -11.2);
});
