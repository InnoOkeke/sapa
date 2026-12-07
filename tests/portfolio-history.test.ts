import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDailyMoneyNoteText,
  computeHoldingPnlWithContext,
  computePortfolioHistoryStats,
  downsampleHistoryPoints,
  parsePortfolioRange,
  parseWalletPnlPayload,
  type PortfolioHistoryPoint,
} from "../src/lib/portfolio-stats.ts";

test("parsePortfolioRange accepts 24h/7d/30d and defaults invalid inputs to 7d", () => {
  assert.equal(parsePortfolioRange("24h"), "24h");
  assert.equal(parsePortfolioRange("7d"), "7d");
  assert.equal(parsePortfolioRange("30d"), "30d");
  assert.equal(parsePortfolioRange("90d"), "7d");
  assert.equal(parsePortfolioRange(null), "7d");
});

test("parseWalletPnlPayload parses string & number token_stats and skips malformed items", () => {
  const payload = {
    data: {
      attributes: {
        total_realized_pnl_usd: "42.5",
        total_unrealized_pnl_usd: -12.25,
        total_tokens: 3,
        token_stats: [
          {
            address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
            realized_pnl_usd: "10.5",
            unrealized_pnl_usd: "25.0",
            average_buy_price_usd: "0.80",
            average_sell_price_usd: "1.10",
            total_buy_count: 4,
            total_sell_count: "1",
          },
          {
            address: "",
            realized_pnl_usd: "999",
          },
          null,
        ],
      },
    },
  };

  const parsed = parseWalletPnlPayload(payload);
  assert.equal(parsed.realizedUsd, 42.5);
  assert.equal(parsed.unrealizedUsd, -12.25);
  assert.equal(parsed.totalTokensTracked, 3);
  assert.equal(Object.keys(parsed.tokenPnlByMint).length, 1);

  const jup = parsed.tokenPnlByMint["JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"];
  assert.ok(jup);
  assert.equal(jup.realizedUsd, 10.5);
  assert.equal(jup.unrealizedUsd, 25);
  assert.equal(jup.avgBuyPriceUsd, 0.8);
  assert.equal(jup.avgSellPriceUsd, 1.1);
  assert.equal(jup.totalBuyCount, 4);
  assert.equal(jup.totalSellCount, 1);
});

test("computeHoldingPnlWithContext computes cost basis and unrealized percentage", () => {
  const computed = computeHoldingPnlWithContext(
    {
      realizedUsd: 5,
      unrealizedUsd: 25,
      avgBuyPriceUsd: 0.8,
      avgSellPriceUsd: null,
      costBasisUsd: null,
      unrealizedPct: null,
      totalBuyCount: 2,
      totalSellCount: 0,
    },
    100,
    1.05
  );

  assert.ok(computed);
  assert.equal(computed.costBasisUsd, 80);
  assert.ok(Math.abs((computed.unrealizedPct ?? 0) - 31.25) < 1e-6);

  assert.equal(computeHoldingPnlWithContext(undefined, 10, 1), null);
});

test("computePortfolioHistoryStats handles empty, single-point, and multi-point arrays", () => {
  const emptyStats = computePortfolioHistoryStats([]);
  assert.equal(emptyStats.firstUsd, null);
  assert.equal(emptyStats.changeUsd, null);

  const onePoint: PortfolioHistoryPoint[] = [
    { timestamp: "2026-12-07T10:00:00Z", totalUsd: 100, stocksUsd: 20, cryptoUsd: 50, stableUsd: 30 },
  ];
  const singleStats = computePortfolioHistoryStats(onePoint);
  assert.equal(singleStats.firstUsd, 100);
  assert.equal(singleStats.latestUsd, 100);
  assert.equal(singleStats.changeUsd, null);
  assert.equal(singleStats.changePct, null);

  const multi: PortfolioHistoryPoint[] = [
    { timestamp: "2026-12-06T10:00:00Z", totalUsd: 100, stocksUsd: 20, cryptoUsd: 50, stableUsd: 30 },
    { timestamp: "2026-12-06T16:00:00Z", totalUsd: 140, stocksUsd: 30, cryptoUsd: 80, stableUsd: 30 },
    { timestamp: "2026-12-07T10:00:00Z", totalUsd: 125, stocksUsd: 25, cryptoUsd: 70, stableUsd: 30 },
  ];
  const multiStats = computePortfolioHistoryStats(multi);
  assert.equal(multiStats.firstUsd, 100);
  assert.equal(multiStats.latestUsd, 125);
  assert.equal(multiStats.changeUsd, 25);
  assert.equal(multiStats.changePct, 25);
  assert.equal(multiStats.highUsd, 140);
  assert.equal(multiStats.lowUsd, 100);
});

test("downsampleHistoryPoints preserves endpoints and respects maxPoints", () => {
  const points: PortfolioHistoryPoint[] = Array.from({ length: 250 }, (_, i) => ({
    timestamp: new Date(1700000000000 + i * 3600_000).toISOString(),
    totalUsd: 100 + i,
    stocksUsd: 20,
    cryptoUsd: 50 + i,
    stableUsd: 30,
  }));

  const sampled = downsampleHistoryPoints(points, 60);
  assert.ok(sampled.length <= 60);
  assert.equal(sampled[0].timestamp, points[0].timestamp);
  assert.equal(sampled[sampled.length - 1].timestamp, points[points.length - 1].timestamp);
});

test("buildDailyMoneyNoteText formats public text and masks balances in private mode", () => {
  const common = {
    dateLabel: "Dec 7, 2026",
    headline: "Your pocket is up 4.20% in the last 24h",
    details: "CoinGecko tracks $45.00 unrealized gain today.",
    totalUsd: 500,
    stocksUsd: 200,
    stableUsd: 100,
    cryptoUsd: 200,
    change24hUsd: 20.15,
    change24hPct: 4.2,
    realizedUsd: 10,
    unrealizedUsd: 45,
    tradesLast24h: 2,
    topMoverSymbol: "JUP",
    topMoverChange24hPct: 8.5,
    currencyCode: "USD",
    formatAmount: (usd: number) => `$${usd.toFixed(2)}`,
  };

  const publicNote = buildDailyMoneyNoteText({ ...common, hideBalances: false });
  assert.match(publicNote, /\$500\.00/);
  assert.match(publicNote, /\+\$20\.15 \(\+4\.20%\)/);

  const privateNote = buildDailyMoneyNoteText({ ...common, hideBalances: true });
  assert.doesNotMatch(privateNote, /\$500\.00/);
  assert.doesNotMatch(privateNote, /\$45\.00/);
  assert.doesNotMatch(privateNote, /\$20\.15/);
  assert.match(privateNote, /24h Move: \+4\.20%/);
  assert.match(privateNote, /Mix: Stocks 40% · Cash 20% · Crypto 40%/);
});
