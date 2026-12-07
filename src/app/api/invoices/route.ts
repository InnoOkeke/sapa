import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { invoices } from "@/db/schema";
import { isSupportedCurrency } from "@/lib/currencies";
import { getMultiFiatRates } from "@/lib/server/coingecko";
import { isValidSolanaAddress } from "@/lib/server/solana";

const CreateInvoiceSchema = z.object({
  creatorWallet: z.string().refine(isValidSolanaAddress, "Invalid Solana creator wallet."),
  title: z.string().trim().min(2, "Invoice title is required.").max(100),
  clientName: z.string().trim().max(80).optional().nullable(),
  fiatCurrency: z.string().refine(isSupportedCurrency, "Unsupported fiat currency."),
  fiatAmount: z.number().positive("Amount must be greater than 0.").max(1_000_000_000),
  dueInDays: z.number().int().min(0).max(365).optional().nullable(),
  recurrenceInterval: z
    .enum(["none", "weekly", "biweekly", "monthly"])
    .optional()
    .default("none"),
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

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const wallet = (searchParams.get("wallet") || "").trim();
  if (!isValidSolanaAddress(wallet)) {
    return NextResponse.json({ error: "Valid wallet query param is required." }, { status: 400 });
  }

  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(invoices)
      .where(eq(invoices.creatorWallet, wallet))
      .orderBy(desc(invoices.createdAt))
      .limit(50);

    return NextResponse.json({
      invoices: rows.map(serializeInvoice),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load invoices.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = CreateInvoiceSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid invoice payload." },
      { status: 400 }
    );
  }

  const { creatorWallet, title, clientName, fiatCurrency, fiatAmount, dueInDays, recurrenceInterval } =
    parsed.data;

  try {
    const rates = await getMultiFiatRates();
    const usdcFiatRate = rates.usdcFiat[fiatCurrency];
    if (!usdcFiatRate || usdcFiatRate <= 0) {
      return NextResponse.json(
        { error: `Missing live FX rate for ${fiatCurrency}.` },
        { status: 502 }
      );
    }

    const usdcAmount = Number((fiatAmount / usdcFiatRate).toFixed(4));
    if (usdcAmount <= 0) {
      return NextResponse.json(
        { error: "Invoice USDC value is too small." },
        { status: 400 }
      );
    }

    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
    const dueAt =
      dueInDays && dueInDays > 0 ? new Date(Date.now() + dueInDays * 86_400_000) : null;
    const db = getDb();
    const [created] = await db
      .insert(invoices)
      .values({
        id,
        creatorWallet,
        title,
        clientName: clientName || null,
        fiatCurrency,
        fiatAmount,
        usdcAmount,
        fxRateAtCreation: usdcFiatRate,
        dueAt,
        recurrenceInterval,
        status: "PENDING",
      })
      .returning();

    return NextResponse.json({ invoice: serializeInvoice(created) }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create invoice.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
