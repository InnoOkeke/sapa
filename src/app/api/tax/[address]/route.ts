import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { invoices } from "@/db/schema";
import { getWalletPnlAndTrades } from "@/lib/server/coingecko";
import { isValidSolanaAddress } from "@/lib/server/solana";
import type { TaxLedgerRow, TaxReportResponse } from "@/lib/types";

export async function GET(
  _req: Request,
  context: { params: Promise<{ address: string }> }
) {
  const { address } = await context.params;
  if (!isValidSolanaAddress(address)) {
    return NextResponse.json({ error: "Invalid Solana wallet address." }, { status: 400 });
  }

  try {
    const db = getDb();
    const [paidInvoices, pnlAndTrades] = await Promise.all([
      db
        .select()
        .from(invoices)
        .where(and(eq(invoices.creatorWallet, address), eq(invoices.status, "PAID")))
        .orderBy(desc(invoices.paidAt))
        .limit(100),
      getWalletPnlAndTrades(address),
    ]);

    const invoiceRows: TaxLedgerRow[] = paidInvoices.map((inv) => ({
      id: `inv-${inv.id}`,
      source: "invoice",
      timestamp: (inv.paidAt || inv.createdAt).toISOString(),
      label: `Invoice: ${inv.title}${inv.clientName ? ` (${inv.clientName})` : ""}`,
      tokenSummary: `${inv.usdcAmount.toFixed(2)} USDC settled${
        inv.paidTokenSymbol ? ` (paid in ${inv.paidTokenSymbol})` : ""
      }`,
      amountUsd: inv.usdcAmount,
      txHash: inv.paidTxSignature || "",
      direction: "inflow",
    }));

    const tradeRows: TaxLedgerRow[] = pnlAndTrades.trades.map((t) => ({
      id: `dex-${t.id}`,
      source: "dex_trade",
      timestamp: t.timestamp,
      label: `Solana DEX ${t.kind.toUpperCase()}`,
      tokenSummary: `${t.fromAmount.toLocaleString("en-US", {
        maximumFractionDigits: 4,
      })} ${t.fromTokenSymbol || t.fromTokenAddress.slice(0, 4)} -> ${t.toAmount.toLocaleString(
        "en-US",
        { maximumFractionDigits: 4 }
      )} ${t.toTokenSymbol || t.toTokenAddress.slice(0, 4)}`,
      amountUsd: t.volumeUsd,
      txHash: t.txHash,
      direction: "swap",
    }));

    const rows = [...invoiceRows, ...tradeRows].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    const invoiceIncomeUsd = invoiceRows.reduce((acc, r) => acc + r.amountUsd, 0);
    const dexVolumeUsd = tradeRows.reduce((acc, r) => acc + r.amountUsd, 0);

    const response: TaxReportResponse = {
      walletAddress: address,
      updatedAt: new Date().toISOString(),
      totals: {
        paidInvoicesCount: invoiceRows.length,
        invoiceIncomeUsd,
        dexTradesCount: tradeRows.length,
        dexVolumeUsd,
        realizedPnlUsd: pnlAndTrades.realizedUsd,
      },
      rows,
    };

    return NextResponse.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to build tax report.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
