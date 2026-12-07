import assert from "node:assert/strict";
import test from "node:test";
import { USDC_MINT, WSOL_MINT, evaluateSwapBalance } from "../src/lib/balance-check.ts";
import type { WalletHolding } from "../src/lib/types.ts";

const NVDAX_MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";

function makeHolding(overrides: Partial<WalletHolding>): WalletHolding {
  return {
    mint: WSOL_MINT,
    symbol: "SOL",
    name: "Solana",
    imageUrl: null,
    decimals: 9,
    uiAmount: 0,
    rawAmount: "0",
    priceUsd: null,
    valueUsd: null,
    change24hPct: null,
    liquidityUsd: null,
    category: "crypto",
    isToken2022: false,
    ...overrides,
  };
}

test("enforces 0.0045 SOL reserve when buying an unheld Token-2022 stock", () => {
  const holdings = [
    makeHolding({
      mint: WSOL_MINT,
      symbol: "SOL",
      uiAmount: 0.012,
      rawAmount: "12000000",
    }),
  ];

  const blocked = evaluateSwapBalance({
    inputMint: WSOL_MINT,
    outputMint: NVDAX_MINT,
    inputSymbol: "SOL",
    inputDecimals: 9,
    amountUi: 0.01,
    amountRaw: "10000000",
    holdings,
  });

  assert.equal(blocked.sufficient, false);
  assert.equal(blocked.solReserveUi, 0.0045);
  assert.equal(blocked.maxSpendableUi, 0.0075);
  assert.match(blocked.reason || "", /Insufficient SOL/);

  const allowed = evaluateSwapBalance({
    inputMint: WSOL_MINT,
    outputMint: NVDAX_MINT,
    inputSymbol: "SOL",
    inputDecimals: 9,
    amountUi: 0.007,
    amountRaw: "7000000",
    holdings,
  });

  assert.equal(allowed.sufficient, true);
  assert.equal(allowed.reason, null);
});

test("uses smaller 0.0025 SOL reserve when output token is already held", () => {
  const holdings = [
    makeHolding({
      mint: WSOL_MINT,
      symbol: "SOL",
      uiAmount: 0.013,
      rawAmount: "13000000",
    }),
    makeHolding({
      mint: NVDAX_MINT,
      symbol: "NVDAX",
      name: "NVIDIA xStock",
      decimals: 8,
      uiAmount: 0.05,
      rawAmount: "5000000",
      category: "stock",
      isToken2022: true,
    }),
  ];

  const ok = evaluateSwapBalance({
    inputMint: WSOL_MINT,
    outputMint: NVDAX_MINT,
    inputSymbol: "SOL",
    inputDecimals: 9,
    amountUi: 0.01,
    amountRaw: "10000000",
    holdings,
  });

  assert.equal(ok.solReserveUi, 0.0025);
  assert.equal(ok.sufficient, true);
});

test("requires SOL fee reserve when buying with USDC", () => {
  const noSolHoldings = [
    makeHolding({
      mint: USDC_MINT,
      symbol: "USDC",
      decimals: 6,
      uiAmount: 100,
      rawAmount: "100000000",
      category: "stable",
    }),
  ];

  const blocked = evaluateSwapBalance({
    inputMint: USDC_MINT,
    outputMint: NVDAX_MINT,
    inputSymbol: "USDC",
    inputDecimals: 6,
    amountUi: 25,
    amountRaw: "25000000",
    holdings: noSolHoldings,
  });

  assert.equal(blocked.sufficient, false);
  assert.equal(blocked.solReserveUi, 0.0025);
  assert.match(blocked.reason || "", /at least 0\.0025 SOL/);

  const withSolHoldings = [
    ...noSolHoldings,
    makeHolding({
      mint: WSOL_MINT,
      symbol: "SOL",
      uiAmount: 0.005,
      rawAmount: "5000000",
    }),
  ];

  const allowed = evaluateSwapBalance({
    inputMint: USDC_MINT,
    outputMint: NVDAX_MINT,
    inputSymbol: "USDC",
    inputDecimals: 6,
    amountUi: 25,
    amountRaw: "25000000",
    holdings: withSolHoldings,
  });

  assert.equal(allowed.sufficient, true);
});

test("compares exact raw BigInt amounts for Max sells with 8 decimals", () => {
  const holdings = [
    makeHolding({
      mint: WSOL_MINT,
      symbol: "SOL",
      uiAmount: 0.05,
      rawAmount: "50000000",
    }),
    makeHolding({
      mint: NVDAX_MINT,
      symbol: "NVDAX",
      decimals: 8,
      uiAmount: 1.23456789,
      rawAmount: "123456789",
      category: "stock",
    }),
  ];

  const maxAllowed = evaluateSwapBalance({
    inputMint: NVDAX_MINT,
    outputMint: USDC_MINT,
    inputSymbol: "NVDAX",
    inputDecimals: 8,
    amountUi: 1.23456789,
    amountRaw: "123456789",
    holdings,
  });
  assert.equal(maxAllowed.sufficient, true);

  const overRaw = evaluateSwapBalance({
    inputMint: NVDAX_MINT,
    outputMint: USDC_MINT,
    inputSymbol: "NVDAX",
    inputDecimals: 8,
    amountUi: 1.2345679,
    amountRaw: "123456790",
    holdings,
  });
  assert.equal(overRaw.sufficient, false);
});
