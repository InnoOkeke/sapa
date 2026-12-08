import assert from "node:assert/strict";
import test from "node:test";
import {
  parseHoldersChartPayload,
  parseTopTradersPayload,
} from "../src/lib/onchain-intel.ts";

test("parseHoldersChartPayload classifies growing, shrinking, flat, and empty series", () => {
  const growing = parseHoldersChartPayload({
    data: {
      attributes: {
        token_holders_list: [
          ["2026-11-10T00:00:00Z", 1000],
          ["2026-11-25T00:00:00Z", 1250],
        ],
      },
    },
  });
  assert.equal(growing.trend, "growing");
  assert.equal(growing.startCount, 1000);
  assert.equal(growing.latestCount, 1250);
  assert.equal(growing.deltaCount, 250);
  assert.equal(growing.deltaPct, 25);
  assert.match(growing.headline, /accumulating/);

  const shrinking = parseHoldersChartPayload({
    data: {
      attributes: {
        token_holders_list: [
          ["2026-11-25T00:00:00Z", 900],
          ["2026-11-10T00:00:00Z", 1000],
        ],
      },
    },
  });
  assert.equal(shrinking.trend, "shrinking");
  assert.equal(shrinking.deltaCount, -100);
  assert.equal(shrinking.deltaPct, -10);
  assert.match(shrinking.headline, /exiting/);

  const flat = parseHoldersChartPayload({
    data: {
      attributes: {
        history: [
          [1762732800, 1000],
          [1764028800, 1008],
        ],
      },
    },
  });
  assert.equal(flat.trend, "flat");
  assert.equal(flat.points.length, 2);

  const empty = parseHoldersChartPayload({});
  assert.equal(empty.trend, "unknown");
  assert.equal(empty.points.length, 0);
});

test("parseTopTradersPayload parses string PnL, tracks active holdings, and handles empty arrays", () => {
  const empty = parseTopTradersPayload({ data: { attributes: { traders: [] } } });
  assert.equal(empty.traders.length, 0);
  assert.equal(empty.tone, "neutral");

  const activeSmartMoney = parseTopTradersPayload(
    {
      data: {
        attributes: {
          traders: [
            {
              address: "WalletOne111",
              name: "SmartWhale",
              realized_pnl_usd: "120000.5",
              unrealized_pnl_usd: "45000.25",
              token_balance: "5000",
              total_buy_count: 10,
              total_sell_count: 2,
              total_buy_usd: "100000",
              total_sell_usd: "150000",
            },
            {
              address: "WalletTwo222",
              realized_pnl_usd: "80000",
              unrealized_pnl_usd: null,
              token_balance: null,
              total_buy_count: 5,
              total_sell_count: 5,
            },
          ],
        },
      },
    },
    1
  );

  assert.equal(activeSmartMoney.traders.length, 1);
  assert.equal(activeSmartMoney.traders[0].label, "SmartWhale");
  assert.equal(activeSmartMoney.totalRealizedUsd, 200000.5);
  assert.equal(activeSmartMoney.totalUnrealizedUsd, 45000.25);
  assert.equal(activeSmartMoney.activeHoldingCount, 1);
  assert.equal(activeSmartMoney.tone, "green");
});
