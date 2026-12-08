import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SAPA_APP_URL,
  formatTelegramAlertMessage,
  parseTelegramStartCommand,
  resolveAlertAppUrl,
  shouldTriggerPriceAlert,
} from "../src/lib/alerts.ts";

test("shouldTriggerPriceAlert triggers above/below accurately and ignores inactive/invalid prices", () => {
  assert.equal(
    shouldTriggerPriceAlert({ direction: "above", targetPriceUsd: 150, status: "ACTIVE" }, 150),
    true
  );
  assert.equal(
    shouldTriggerPriceAlert({ direction: "above", targetPriceUsd: 150, status: "ACTIVE" }, 149.9),
    false
  );
  assert.equal(
    shouldTriggerPriceAlert({ direction: "below", targetPriceUsd: 100, status: "ACTIVE" }, 99.5),
    true
  );
  assert.equal(
    shouldTriggerPriceAlert({ direction: "below", targetPriceUsd: 100, status: "ACTIVE" }, 101),
    false
  );
  assert.equal(
    shouldTriggerPriceAlert({ direction: "above", targetPriceUsd: 150, status: "PAUSED" }, 200),
    false
  );
  assert.equal(
    shouldTriggerPriceAlert({ direction: "above", targetPriceUsd: 150, status: "TRIGGERED" }, 200),
    false
  );
  assert.equal(
    shouldTriggerPriceAlert({ direction: "above", targetPriceUsd: 150, status: "ACTIVE" }, null),
    false
  );
  assert.equal(
    shouldTriggerPriceAlert({ direction: "below", targetPriceUsd: 150, status: "ACTIVE" }, 0),
    false
  );
});

test("formatTelegramAlertMessage includes symbol, target price, live price, and asset link", () => {
  const msg = formatTelegramAlertMessage({
    symbol: "NVDAX",
    name: "NVIDIA xStock",
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    assetKind: "stock",
    direction: "above",
    targetPriceUsd: 190,
    triggeredPriceUsd: 192.45,
    appUrl: "https://sapa.inno-okeke.workers.dev/",
  });

  assert.match(msg, /NVDAX/);
  assert.match(msg, /\$190\.00/);
  assert.match(msg, /\$192\.45/);
  assert.match(
    msg,
    /https:\/\/sapa\.inno-okeke\.workers\.dev\/markets\/Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh\?kind=stock/
  );
});

test("parseTelegramStartCommand parses /start, /alerts, /unlink, and ignores plain chat", () => {
  assert.deepEqual(
    parseTelegramStartCommand("/start H8hQ1MYGQVKkQXL7naS6bUaDBmkZn4xf8Zgck2H9u4Fe"),
    { command: "start", arg: "H8hQ1MYGQVKkQXL7naS6bUaDBmkZn4xf8Zgck2H9u4Fe" }
  );
  assert.deepEqual(parseTelegramStartCommand("/START@sapa_alerts_bot"), {
    command: "start",
    arg: null,
  });
  assert.deepEqual(parseTelegramStartCommand("/alerts"), { command: "alerts", arg: null });
  assert.deepEqual(parseTelegramStartCommand("/unlink"), { command: "unlink", arg: null });
  assert.deepEqual(parseTelegramStartCommand("hello there"), { command: null, arg: null });
});

test("resolveAlertAppUrl ignores localhost origins and prefers production origin or fallback", () => {
  assert.equal(
    resolveAlertAppUrl({
      headerUrl: null,
      requestUrl: "http://localhost:3000/api/cron/alerts",
      envAppUrl: "http://127.0.0.1:3000",
    }),
    DEFAULT_SAPA_APP_URL
  );

  assert.equal(
    resolveAlertAppUrl({
      headerUrl: "https://sapa.inno-okeke.workers.dev/",
      requestUrl: "http://localhost:3000/api/cron/alerts",
      envAppUrl: null,
    }),
    "https://sapa.inno-okeke.workers.dev"
  );

  assert.equal(
    resolveAlertAppUrl({
      headerUrl: "http://localhost:3000",
      requestUrl: "https://sapa.inno-okeke.workers.dev/api/cron/alerts",
      envAppUrl: null,
    }),
    "https://sapa.inno-okeke.workers.dev"
  );
});
