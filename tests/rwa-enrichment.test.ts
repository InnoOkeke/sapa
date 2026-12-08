import assert from "node:assert/strict";
import test from "node:test";
import { parseRwaDetailPayload, resolveRwaIdFromList } from "../src/lib/rwa-enrichment.ts";

const SAMPLE_LIST = [
  { id: "nvidia", symbol: "nvda", name: "Nvidia", asset_type: "stock" },
  { id: "apple", symbol: "aapl", name: "Apple", asset_type: "stock" },
  { id: "ishares-silver-trust", symbol: "slv", name: "iShares Silver Trust", asset_type: "etf" },
  { id: "gold", symbol: "xau", name: "Gold", asset_type: "commodity" },
  { id: "silver", symbol: "xag", name: "Silver", asset_type: "commodity" },
];

test("resolveRwaIdFromList matches stocks, stripped xStocks/Ondo symbols, and commodity aliases", () => {
  assert.equal(
    resolveRwaIdFromList(SAMPLE_LIST, {
      referenceSymbol: "NVDA",
      symbol: "NVDAx",
      name: "NVIDIA xStock",
      kind: "stock",
    }),
    "nvidia"
  );

  assert.equal(
    resolveRwaIdFromList(SAMPLE_LIST, {
      referenceSymbol: null,
      symbol: "AAPLon",
      name: "Apple Ondo",
      kind: "stock",
    }),
    "apple"
  );

  assert.equal(
    resolveRwaIdFromList(SAMPLE_LIST, {
      referenceSymbol: null,
      symbol: "SLVon",
      name: "Silver Trust Ondo",
      kind: "commodity",
    }),
    "ishares-silver-trust"
  );

  assert.equal(
    resolveRwaIdFromList(SAMPLE_LIST, {
      referenceSymbol: null,
      symbol: "PAXG",
      name: "PAX Gold",
      kind: "commodity",
    }),
    "gold"
  );
});

test("parseRwaDetailPayload parses CoinGecko /rwas/{id}?tokenized_market_data=true response", () => {
  const parsed = parseRwaDetailPayload({
    id: "nvidia",
    symbol: "nvda",
    name: "Nvidia",
    asset_type: "stock",
    web_slug: "nvidia",
    last_updated: "2026-12-08T07:46:40Z",
    tokenized_market_data: {
      current_price: 133.97,
      market_cap: 387137791.82,
      total_volume: 187424955.33,
      high_24h: 137.21,
      low_24h: 127.12,
      market_cap_change_24h: 15910725.54,
      market_cap_change_percentage_24h: 4.28,
      price_change_percentage_1h_in_currency: 0.02,
      price_change_percentage_24h_in_currency: -2.2,
      price_change_percentage_7d_in_currency: -11.93,
      price_change_percentage_30d_in_currency: -28.4,
      price_change_percentage_1y_in_currency: -26.65,
    },
  });

  assert.ok(parsed);
  assert.equal(parsed.rwaId, "nvidia");
  assert.equal(parsed.symbol, "NVDA");
  assert.equal(parsed.assetType, "stock");
  assert.equal(parsed.globalTokenizedMarketCapUsd, 387137791.82);
  assert.equal(parsed.performance.h24, -2.2);
  assert.equal(parsed.performance.y1, -26.65);
  assert.equal(parsed.coingeckoRwaUrl, "https://www.coingecko.com/en/rwas/nvidia");

  assert.equal(parseRwaDetailPayload({ id: "nvidia" }), null);
  assert.equal(parseRwaDetailPayload(null), null);
});
