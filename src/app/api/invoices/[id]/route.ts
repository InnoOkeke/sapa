import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { invoices } from "@/db/schema";
import { getMultiFiatRates } from "@/lib/server/coingecko";
import { isValidSolanaAddress } from "@/lib/server/solana";

const PatchInvoiceSchema = z.object({
  creatorWallet: z.string().refine(isValidSolanaAddress, "Invalid Solana creator wallet."),
  action: z.enum(["cancel", "remind"]),
});

function serializeInvoice(row: typeof invoices.$inferSelect) {
  return {
    ...row,
    dueAt: row.dueAt ? row.dueAt.toISOString() : null,
    recurrenceInterval: row.recurrenceInterval || "none",
    lastRemindedAt: row.lastRemindedAt ? row.lastRemindedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
  };
}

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
      invoice: serializeInvoice(row),
      rates,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load invoice.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = PatchInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid invoice update payload." },
      { status: 400 }
    );
  }

  try {
    const db = getDb();
    const [existing] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!existing) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    if (existing.creatorWallet !== parsed.data.creatorWallet) {
      return NextResponse.json(
        { error: "Only the wallet that created this invoice can update it." },
        { status: 403 }
      );
    }

    if (parsed.data.action === "remind") {
      if (existing.status === "PAID" || existing.status === "CANCELLED") {
        return NextResponse.json(
          { error: `Cannot send reminder for a ${existing.status.toLowerCase()} invoice.` },
          { status: 409 }
        );
      }

      const [updated] = await db
        .update(invoices)
        .set({ lastRemindedAt: new Date() })
        .where(eq(invoices.id, id))
        .returning();

      return NextResponse.json({ invoice: serializeInvoice(updated) });
    }

    if (existing.status === "PAID") {
      return NextResponse.json(
        { error: "Paid invoices cannot be cancelled." },
        { status: 409 }
      );
    }

    if (existing.status === "CANCELLED") {
      return NextResponse.json({ invoice: serializeInvoice(existing) });
    }

    const [updated] = await db
      .update(invoices)
      .set({ status: "CANCELLED" })
      .where(eq(invoices.id, id))
      .returning();

    return NextResponse.json({ invoice: serializeInvoice(updated) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to cancel invoice.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
