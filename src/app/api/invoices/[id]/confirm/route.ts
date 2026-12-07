import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { invoices } from "@/db/schema";
import { isSupportedCurrency } from "@/lib/currencies";
import { getMultiFiatRates } from "@/lib/server/coingecko";
import { isValidSolanaAddress, verifyTransactionConfirmed } from "@/lib/server/solana";

const ConfirmSchema = z.object({
  signature: z.string().trim().min(32, "Valid Solana transaction signature required."),
  paidByWallet: z.string().refine(isValidSolanaAddress, "Invalid payer wallet address."),
  paidTokenMint: z.string().refine(isValidSolanaAddress, "Invalid paid token mint."),
  paidTokenSymbol: z.string().trim().min(1).max(24),
  paidTokenAmount: z.number().nonnegative(),
});

export async function POST(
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

  const parsed = ConfirmSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid confirmation payload." },
      { status: 400 }
    );
  }

  try {
    const db = getDb();
    const [existing] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!existing) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    if (existing.status === "CANCELLED") {
      return NextResponse.json(
        { error: "This invoice was cancelled by its creator." },
        { status: 409 }
      );
    }

    if (existing.status === "PAID") {
      return NextResponse.json({
        invoice: {
          ...existing,
          createdAt: existing.createdAt.toISOString(),
          paidAt: existing.paidAt ? existing.paidAt.toISOString() : null,
        },
      });
    }

    const verification = await verifyTransactionConfirmed(parsed.data.signature);
    if (!verification.confirmed) {
      return NextResponse.json(
        { error: verification.errorMessage || "Transaction not confirmed on Solana Mainnet." },
        { status: 409 }
      );
    }

    const rates = await getMultiFiatRates().catch(() => null);
    const fxRate =
      rates && isSupportedCurrency(existing.fiatCurrency)
        ? rates.usdcFiat[existing.fiatCurrency]
        : existing.fxRateAtCreation;

    const paidFiatValue = Number((existing.usdcAmount * fxRate).toFixed(2));
    const paidAt = verification.blockTime
      ? new Date(verification.blockTime * 1000)
      : new Date();

    const [updated] = await db
      .update(invoices)
      .set({
        status: "PAID",
        paidTxSignature: parsed.data.signature,
        paidByWallet: parsed.data.paidByWallet,
        paidTokenMint: parsed.data.paidTokenMint,
        paidTokenSymbol: parsed.data.paidTokenSymbol,
        paidTokenAmount: parsed.data.paidTokenAmount,
        paidFiatValue,
        paidAt,
      })
      .where(eq(invoices.id, id))
      .returning();

    return NextResponse.json({
      invoice: {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
        paidAt: updated.paidAt ? updated.paidAt.toISOString() : null,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to confirm invoice payment.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
