import assert from "node:assert/strict";
import test from "node:test";
import {
  buildInvoiceReminderText,
  buildInvoicesCsv,
  computeNextDueDateIso,
  getInvoiceLifecycle,
} from "../src/lib/invoice-utils.ts";

test("getInvoiceLifecycle detects overdue vs future pending vs paid/cancelled", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");

  const overdue = getInvoiceLifecycle(
    { status: "PENDING", dueAt: "2026-12-05T12:00:00Z" },
    now
  );
  assert.equal(overdue.displayStatus, "OVERDUE");
  assert.equal(overdue.isOverdue, true);
  assert.equal(overdue.dueLabel, "Overdue 2d");

  const upcoming = getInvoiceLifecycle(
    { status: "PENDING", dueAt: "2026-12-10T12:00:00Z" },
    now
  );
  assert.equal(upcoming.displayStatus, "PENDING");
  assert.equal(upcoming.isOverdue, false);
  assert.equal(upcoming.dueLabel, "Due in 3d");

  const paid = getInvoiceLifecycle(
    { status: "PAID", dueAt: "2026-12-01T12:00:00Z" },
    now
  );
  assert.equal(paid.displayStatus, "PAID");
  assert.equal(paid.isOverdue, false);
});

test("buildInvoiceReminderText includes client, title, amount, overdue hint, and URL", () => {
  const msg = buildInvoiceReminderText({
    title: "Web3 Audit",
    clientName: "Ada",
    formattedAmount: "₦150,000",
    usdcAmount: 100,
    checkoutUrl: "https://sapa.inno-okeke.workers.dev/pay/inv123",
    dueLabel: "Overdue 2d",
    isOverdue: true,
  });

  assert.match(msg, /Hi Ada,/);
  assert.match(msg, /Web3 Audit/);
  assert.match(msg, /overdue \(Overdue 2d\)/);
  assert.match(msg, /₦150,000 \(100\.00 USDC on Solana\)/);
  assert.match(msg, /https:\/\/sapa\.inno-okeke.workers\.dev\/pay\/inv123/);
});

test("buildInvoicesCsv generates escaped RFC 4180 CSV rows", () => {
  const csv = buildInvoicesCsv([
    {
      id: "inv1",
      title: 'Design "Hero", Header',
      clientName: "Acme, Inc.",
      status: "PAID",
      fiatCurrency: "USD",
      fiatAmount: 250,
      usdcAmount: 250,
      fxRateAtCreation: 1,
      recurrenceInterval: "monthly",
      dueAt: "2026-12-14T00:00:00Z",
      createdAt: "2026-12-07T00:00:00Z",
      paidAt: "2026-12-07T01:00:00Z",
      paidTokenSymbol: "USDC",
      paidTokenAmount: 250,
      paidTxSignature: "sig123",
    },
  ]);

  const lines = csv.split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^ID,Title,Client,Status/);
  assert.match(lines[1], /^inv1,"Design ""Hero"", Header","Acme, Inc\.",PAID/);
});

test("computeNextDueDateIso computes weekly, biweekly, monthly, and none cleanly", () => {
  const base = Date.parse("2026-12-01T00:00:00Z");
  assert.equal(computeNextDueDateIso("none", base), null);
  assert.equal(computeNextDueDateIso("weekly", base), "2026-12-08T00:00:00.000Z");
  assert.equal(computeNextDueDateIso("biweekly", base), "2026-12-15T00:00:00.000Z");
  assert.equal(computeNextDueDateIso("monthly", base), "2026-12-31T00:00:00.000Z");
});
