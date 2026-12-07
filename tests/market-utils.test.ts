import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateStockPeg,
  filterAndSortStocks,
  filterAndSortTokens,
  getUsMarketStatus,
  type StockLike,
  type TokenLike,
} from "../src/lib/market-utils.ts";

test("getUsMarketStatus accurately classifies open, pre-market, after-hours, overnight, and weekend ET times", () => {
  // Dec 2026 is EST (UTC-5)
  const open = getUsMarketStatus(new Date("2026-12-08T15:00:00Z")); // Tue 10:00 AM ET
  assert.equal(open.session, "open");
  assert.equal(open.isRegularOpen, true);
  assert.equal(open.tone, "green");

  const pre = getUsMarketStatus(new Date("2026-12-08T12:15:00Z")); // Tue 7:15 AM ET
  assert.equal(pre.session, "pre_market");
  assert.equal(pre.isRegularOpen, false);

  const after = getUsMarketStatus(new Date("2026-12-08T22:30:00Z")); // Tue 5:30 PM ET
  assert.equal(after.session, "after_hours");
  assert.equal(after.isRegularOpen, false);

  const overnight = getUsMarketStatus(new Date("2026-12-09T03:30:00Z")); // Tue 10:30 PM ET
  assert.equal(overnight.session, "overnight");
  assert.equal(overnight.isRegularOpen, false);

  const weekend = getUsMarketStatus(new Date("2026-12-05T16:00:00Z")); // Sat 11:00 AM ET
  assert.equal(weekend.session, "weekend");
  assert.equal(weekend.isRegularOpen, false);
});

const SAMPLE_TOKENS: TokenLike[] = [
  {
    mint: "MintA",
    symbol: "ALPHA",
    name: "Alpha Token",
    verified: true,
    poolCreatedAt: "2026-12-07T20:00:00Z",
    liquidityUsd: 50000,
    priceChangePct: { m5: 1, h1: 2, h6: 3, h24: 12.5 },
    volumeUsd: { m5: 100, h1: 1000, h6: 5000, h24: 120000 },
  },
  {
    mint: "MintB",
    symbol: "BETA",
    name: "Beta Token",
    verified: false,
    poolCreatedAt: "2026-12-07T21:30:00Z",
    liquidityUsd: 8000,
    priceChangePct: { m5: null, h1: null, h6: null, h24: null },
    volumeUsd: { m5: 50, h1: 500, h6: 1000, h24: 15000 },
  },
  {
    mint: "MintC",
    symbol: "GAMMA",
    name: "Gamma Protocol",
    verified: true,
    poolCreatedAt: "2026-11-01T00:00:00Z",
    liquidityUsd: 350000,
    priceChangePct: { m5: -2, h1: -1, h6: 0, h24: -4.2 },
    volumeUsd: { m5: 500, h1: 4000, h6: 20000, h24: 450000 },
  },
];

test("filterAndSortTokens filters by liquidity, verified, and age and pushes nulls last", () => {
  const nowMs = Date.parse("2026-12-07T22:00:00Z");

  const liqVerified = filterAndSortTokens(
    SAMPLE_TOKENS,
    "h24",
    { query: "", minLiquidityUsd: 10000, verifiedOnly: true, maxAgeHours: null, nowMs },
    "liquidity_desc"
  );
  assert.deepEqual(
    liqVerified.map((t) => t.symbol),
    ["GAMMA", "ALPHA"]
  );

  const under24hNewest = filterAndSortTokens(
    SAMPLE_TOKENS,
    "h24",
    { query: "", minLiquidityUsd: 0, verifiedOnly: false, maxAgeHours: 24, nowMs },
    "newest"
  );
  assert.deepEqual(
    under24hNewest.map((t) => t.symbol),
    ["BETA", "ALPHA"]
  );

  const changeDesc = filterAndSortTokens(
    SAMPLE_TOKENS,
    "h24",
    { query: "", minLiquidityUsd: 0, verifiedOnly: false, maxAgeHours: null, nowMs },
    "change_desc"
  );
  assert.deepEqual(
    changeDesc.map((t) => t.symbol),
    ["ALPHA", "GAMMA", "BETA"]
  );
});

test("filterAndSortStocks filters by assetClass and sorts tightest peg with nulls last", () => {
  const stocks: StockLike[] = [
    {
      symbol: "NVDAX",
      name: "NVIDIA xStock",
      referenceSymbol: "NVDA",
      solanaMint: "M1",
      assetClass: "equity",
      spreadPct: 1.4,
      priceChange24hPct: 2.1,
      priceChangePct: { m5: null, h1: null, h6: null, h24: 2.1 },
      marketCapUsd: 3_000_000_000_000,
      solanaLiquidityUsd: 500_000,
    },
    {
      symbol: "SPYX",
      name: "SPY xStock",
      referenceSymbol: "SPY",
      solanaMint: "M2",
      assetClass: "etf",
      spreadPct: -0.15,
      priceChange24hPct: 0.4,
      priceChangePct: { m5: null, h1: null, h6: null, h24: 0.4 },
      marketCapUsd: 500_000_000_000,
      solanaLiquidityUsd: 800_000,
    },
    {
      symbol: "AAPLX",
      name: "Apple xStock",
      referenceSymbol: "AAPL",
      solanaMint: "M3",
      assetClass: "equity",
      spreadPct: null,
      priceChange24hPct: 1.0,
      priceChangePct: { m5: null, h1: null, h6: null, h24: 1.0 },
      marketCapUsd: 3_200_000_000_000,
      solanaLiquidityUsd: 200_000,
    },
  ];

  const equitiesOnly = filterAndSortStocks(
    stocks,
    "h24",
    { query: "", assetClass: "equity" },
    "mcap_desc"
  );
  assert.deepEqual(
    equitiesOnly.map((s) => s.symbol),
    ["AAPLX", "NVDAX"]
  );

  const bySpread = filterAndSortStocks(
    stocks,
    "h24",
    { query: "", assetClass: "all" },
    "spread_asc"
  );
  assert.deepEqual(
    bySpread.map((s) => s.symbol),
    ["SPYX", "NVDAX", "AAPLX"]
  );
});

test("evaluateStockPeg labels tight, mild premium, wide discount, and unknown quotes", () => {
  const tight = evaluateStockPeg({
    onchainPriceUsd: 100.2,
    referencePriceUsd: 100,
    spreadPct: 0.2,
    symbol: "NVDAX",
    referenceSymbol: "NVDA",
    marketSession: "open",
  });
  assert.equal(tight.status, "tight");
  assert.equal(tight.tone, "green");

  const mild = evaluateStockPeg({
    onchainPriceUsd: 101.1,
    referencePriceUsd: 100,
    spreadPct: 1.1,
    symbol: "TSLAX",
    referenceSymbol: "TSLA",
    marketSession: "after_hours",
  });
  assert.equal(mild.status, "moderate");
  assert.equal(mild.label, "Mild Premium");
  assert.equal(mild.tone, "amber");

  const wide = evaluateStockPeg({
    onchainPriceUsd: 97.5,
    referencePriceUsd: 100,
    spreadPct: -2.5,
    symbol: "AAPLX",
    referenceSymbol: "AAPL",
    marketSession: "weekend",
  });
  assert.equal(wide.status, "wide");
  assert.equal(wide.label, "Wide Discount");
  assert.equal(wide.tone, "red");

  const missing = evaluateStockPeg({
    onchainPriceUsd: 100,
    referencePriceUsd: null,
    spreadPct: null,
    symbol: "METAX",
    referenceSymbol: "META",
    marketSession: "open",
  });
  assert.equal(missing.status, "unknown");
});
