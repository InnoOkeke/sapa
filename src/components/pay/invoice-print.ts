import { buildInvoicesCsv, formatRecurrenceLabel, getInvoiceLifecycle } from "@/lib/invoice-utils";
import type { InvoiceRecord } from "@/lib/types";
import { shortenAddress } from "@/lib/utils";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function downloadInvoicesCsv(invoices: InvoiceRecord[]): void {
  if (typeof document === "undefined" || invoices.length === 0) return;
  const csv = buildInvoicesCsv(invoices);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sapa-invoices-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function printInvoiceReceiptPdf(
  invoice: InvoiceRecord,
  formattedFiat: string,
  checkoutUrl: string
): void {
  if (typeof window === "undefined") return;
  const win = window.open("", "_blank", "noopener,noreferrer,width=780,height=920");
  if (!win) return;

  const lifecycle = getInvoiceLifecycle(invoice);
  const schedule = formatRecurrenceLabel(invoice.recurrenceInterval) || "One-time";
  const createdStr = new Date(invoice.createdAt).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const dueStr = invoice.dueAt
    ? new Date(invoice.dueAt).toLocaleDateString("en-US", { dateStyle: "medium" })
    : "No expiry";
  const paidStr = invoice.paidAt
    ? new Date(invoice.paidAt).toLocaleString("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : null;

  const statusBg =
    lifecycle.displayStatus === "PAID"
      ? "#E3F1E9"
      : lifecycle.displayStatus === "OVERDUE" || lifecycle.displayStatus === "CANCELLED"
      ? "#F7E2E0"
      : "#F8ECD6";
  const statusFg =
    lifecycle.displayStatus === "PAID"
      ? "#156141"
      : lifecycle.displayStatus === "OVERDUE" || lifecycle.displayStatus === "CANCELLED"
      ? "#A62626"
      : "#9A5B13";

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>SAPA Invoice · ${escapeHtml(invoice.title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #F4EFE6; color: #181613; margin: 0; padding: 32px; }
  .card { max-width: 680px; margin: 0 auto; background: #FBF9F4; border: 1px solid #E5DEC9; border-radius: 20px; padding: 32px; }
  .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .brand { font-weight: 800; font-size: 14px; letter-spacing: 0.08em; color: #1B4332; }
  .badge { display: inline-block; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; background: ${statusBg}; color: ${statusFg}; }
  h1 { font-size: 24px; margin: 18px 0 4px; }
  .muted { color: #655F56; font-size: 13px; }
  .amountBox { margin: 22px 0; padding: 18px 20px; border-radius: 14px; background: #F4EFE6; border: 1px solid #E5DEC9; }
  .big { font-size: 32px; font-weight: 800; font-family: ui-monospace, Menlo, monospace; margin: 4px 0; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 20px; font-size: 13px; }
  .cell { background: #F4EFE6; padding: 12px 14px; border-radius: 12px; }
  .label { font-size: 11px; color: #655F56; text-transform: uppercase; letter-spacing: 0.04em; }
  .val { margin-top: 4px; font-weight: 700; word-break: break-word; }
  .footer { margin-top: 24px; padding-top: 16px; border-top: 1px solid #E5DEC9; font-size: 12px; color: #655F56; }
  @media print { body { background: #fff; padding: 0; } .card { border: none; } }
</style>
</head>
<body>
  <div class="card">
    <div class="row">
      <div class="brand">SAPA · SOLANA INVOICE RECEIPT</div>
      <div class="badge">${escapeHtml(lifecycle.displayStatus)}</div>
    </div>
    <h1>${escapeHtml(invoice.title)}</h1>
    <div class="muted">Invoice ID: ${escapeHtml(invoice.id)}${
      invoice.clientName ? ` · Client: ${escapeHtml(invoice.clientName)}` : ""
    }</div>

    <div class="amountBox">
      <div class="label">Invoice Amount</div>
      <div class="big">${escapeHtml(formattedFiat)}</div>
      <div class="muted">USDC Settlement: ${escapeHtml(
        invoice.usdcAmount.toFixed(2)
      )} USDC (FX 1 USDC = ${escapeHtml(
    String(invoice.fxRateAtCreation)
  )} ${escapeHtml(invoice.fiatCurrency)})</div>
    </div>

    <div class="grid">
      <div class="cell">
        <div class="label">Recipient Wallet</div>
        <div class="val">${escapeHtml(shortenAddress(invoice.creatorWallet, 8))}</div>
      </div>
      <div class="cell">
        <div class="label">Schedule &amp; Due Date</div>
        <div class="val">${escapeHtml(schedule)} · ${escapeHtml(dueStr)}</div>
      </div>
      <div class="cell">
        <div class="label">Created At</div>
        <div class="val">${escapeHtml(createdStr)}</div>
      </div>
      <div class="cell">
        <div class="label">${paidStr ? "Paid At" : "Checkout Link"}</div>
        <div class="val">${escapeHtml(paidStr || checkoutUrl)}</div>
      </div>
    </div>

    ${
      invoice.paidTxSignature
        ? `<div class="footer">Solana Tx: ${escapeHtml(
            invoice.paidTxSignature
          )}${
            invoice.paidTokenSymbol
              ? ` · Paid with ${escapeHtml(String(invoice.paidTokenAmount ?? ""))} ${escapeHtml(
                  invoice.paidTokenSymbol
                )}`
              : ""
          }</div>`
        : `<div class="footer">Generated by SAPA · https://sapa.inno-okeke.workers.dev</div>`
    }
  </div>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
