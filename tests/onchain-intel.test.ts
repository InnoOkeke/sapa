import assert from "node:assert/strict";
import test from "node:test";
import {
  parseHoldersChartPayload,
  parseTokenWhaleTradesPayload,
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

test("parseTokenWhaleTradesPayload parses buys/sells, skips anomalous rows, and computes buy pressure", () => {
  const mint = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

  const empty = parseTokenWhaleTradesPayload({ data: [] }, mint, 1000);
  assert.equal(empty.trades.length, 0);
  assert.equal(empty.tone, "neutral");
  assert.equal(empty.buySharePct, null);

  const summary = parseTokenWhaleTradesPayload(
    {
      data: [
        {
          id: "t-old-sell",
          attributes: {
            pool_dex: "meteora",
            block_timestamp: "2026-12-08T06:30:00Z",
            tx_hash: "TxSell111",
            tx_from_address: "MakerSell111",
            kind: "sell",
            from_token_address: mint,
            to_token_address: "So11111111111111111111111111111111111111112",
            from_token_amount: "5000",
            to_token_amount: "16.5",
            price_from_in_usd: "0.20",
            volume_in_usd: "1000",
            is_anomalous: false,
          },
        },
        {
          id: "t-anomalous",
          attributes: {
            pool_dex: "raydium",
            block_timestamp: "2026-12-08T06:35:00Z",
            tx_hash: "TxBad999",
            tx_from_address: "BadMaker",
            kind: "sell",
            from_token_address: mint,
            volume_in_usd: "999999",
            is_anomalous: true,
          },
        },
        {
          id: "t-new-buy",
          attributes: {
            pool_dex: "orca",
            block_timestamp: "2026-12-08T06:40:00Z",
            tx_hash: "TxBuy222",
            tx_from_address: "MakerBuy222",
            kind: "buy",
            from_token_address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
            to_token_address: mint,
            from_token_amount: "3000",
            to_token_amount: "15000",
            price_to_in_usd: "0.20",
            volume_in_usd: "3000",
            is_anomalous: false,
          },
        },
      ],
    },
    mint,
    1000,
    5
  );

  assert.equal(summary.trades.length, 2);
  assert.equal(summary.trades[0].txHash, "TxBuy222");
  assert.equal(summary.trades[0].tokenAmount, 15000);
  assert.equal(summary.trades[1].txHash, "TxSell111");
  assert.equal(summary.trades[1].tokenAmount, 5000);
  assert.equal(summary.buyCount, 1);
  assert.equal(summary.sellCount, 1);
  assert.equal(summary.buyVolumeUsd, 3000);
  assert.equal(summary.sellVolumeUsd, 1000);
  assert.equal(summary.buySharePct, 75);
  assert.equal(summary.tone, "green");
  assert.match(summary.headline, /net buying/i);
});
