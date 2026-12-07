import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { invoices } from "@/db/schema";
import { getMultiFiatRates } from "@/lib/server/coingecko";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  try {
    const db = getDb();
    const [row] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!row) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    const rates = await getMultiFiatRates().catch(() => null);
    return NextResponse.json({
      invoice: {
        ...row,
        createdAt: row.createdAt.toISOString(),
        paidAt: row.paidAt ? row.paidAt.toISOString() : null,
      },
      rates,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load invoice.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
