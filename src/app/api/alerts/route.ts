import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { priceAlerts, telegramLinks } from "@/db/schema";
import type { PriceAlertItem, TelegramLinkSummary } from "@/lib/alerts";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import { isValidSolanaAddress } from "@/lib/server/solana";
import { getTelegramBotUsername, isTelegramConfigured } from "@/lib/server/telegram";

const CreateAlertSchema = z.object({
  walletAddress: z.string().refine(isValidSolanaAddress, "Invalid Solana wallet address."),
  mint: z.string().refine(isValidSolanaAddress, "Invalid Solana token mint address."),
  assetKind: z.enum(["token", "stock", "commodity"]),
  symbol: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(120),
  imageUrl: z.string().trim().url().optional().nullable(),
  direction: z.enum(["above", "below"]),
  targetPriceUsd: z.number().finite().positive(),
  fiatCurrency: z.string().trim().min(3).max(8).optional().default("USD"),
  targetPriceFiat: z.number().finite().positive().optional().nullable(),
  telegramChatId: z
    .string()
    .trim()
    .regex(/^-?\d{5,20}$/, "Invalid Telegram chat ID.")
    .optional()
    .nullable(),
});

const PatchAlertSchema = z.object({
  walletAddress: z.string().refine(isValidSolanaAddress, "Invalid Solana wallet address."),
  id: z.string().trim().min(4).max(64),
  status: z.enum(["ACTIVE", "PAUSED"]),
});

function toAlertItem(row: typeof priceAlerts.$inferSelect): PriceAlertItem {
  return {
    id: row.id,
    walletAddress: row.walletAddress,
    mint: row.mint,
    assetKind:
      row.assetKind === "stock" || row.assetKind === "commodity" ? row.assetKind : "token",
    symbol: row.symbol,
    name: row.name,
    imageUrl: row.imageUrl ?? null,
    direction: row.direction === "below" ? "below" : "above",
    targetPriceUsd: row.targetPriceUsd,
    fiatCurrency: row.fiatCurrency,
    targetPriceFiat: row.targetPriceFiat ?? null,
    status:
      row.status === "TRIGGERED" || row.status === "PAUSED" ? row.status : "ACTIVE",
    triggeredPriceUsd: row.triggeredPriceUsd ?? null,
    lastError: row.lastError ?? null,
    createdAt: row.createdAt.toISOString(),
    triggeredAt: row.triggeredAt ? row.triggeredAt.toISOString() : null,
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
    const [alertRows, linkRows] = await Promise.all([
      db
        .select()
        .from(priceAlerts)
        .where(eq(priceAlerts.walletAddress, wallet))
        .orderBy(desc(priceAlerts.createdAt))
        .limit(50),
      db
        .select()
        .from(telegramLinks)
        .where(eq(telegramLinks.walletAddress, wallet))
        .limit(1),
    ]);

    const link = linkRows[0] || null;
    const telegram: TelegramLinkSummary = {
      linked: Boolean(link),
      chatId: link?.chatId ?? null,
      telegramUsername: link?.telegramUsername ?? null,
      linkedAt: link?.linkedAt ? link.linkedAt.toISOString() : null,
      botConfigured: isTelegramConfigured(),
      botUsername: getTelegramBotUsername(),
    };

    return NextResponse.json({
      alerts: alertRows.map(toAlertItem),
      telegram,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load price alerts.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function POST(req: Request) {
  const rl = await checkRateLimit(req, "alerts_write", 25, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  try {
    const body = await req.json();
    const parsed = CreateAlertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid price alert payload." },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const db = getDb();

    const activeRows = await db
      .select({ id: priceAlerts.id })
      .from(priceAlerts)
      .where(
        and(eq(priceAlerts.walletAddress, input.walletAddress), eq(priceAlerts.status, "ACTIVE"))
      )
      .limit(25);

    if (activeRows.length >= 20) {
      return NextResponse.json(
        { error: "Maximum 20 active alerts per wallet. Pause or delete an existing alert first." },
        { status: 400 }
      );
    }

    const id = `alrt_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const inserted = await db
      .insert(priceAlerts)
      .values({
        id,
        walletAddress: input.walletAddress,
        mint: input.mint,
        assetKind: input.assetKind,
        symbol: input.symbol,
        name: input.name,
        imageUrl: input.imageUrl ?? null,
        direction: input.direction,
        targetPriceUsd: input.targetPriceUsd,
        fiatCurrency: input.fiatCurrency.toUpperCase(),
        targetPriceFiat: input.targetPriceFiat ?? null,
        telegramChatId: input.telegramChatId ?? null,
        status: "ACTIVE",
      })
      .returning();

    return NextResponse.json({ alert: toAlertItem(inserted[0]) }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save price alert.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const rl = await checkRateLimit(req, "alerts_write", 25, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  try {
    const body = await req.json();
    const parsed = PatchAlertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid alert update payload." },
        { status: 400 }
      );
    }

    const { walletAddress, id, status } = parsed.data;
    const db = getDb();

    const updates =
      status === "ACTIVE"
        ? { status: "ACTIVE", triggeredAt: null, triggeredPriceUsd: null, lastError: null }
        : { status: "PAUSED" };

    const updated = await db
      .update(priceAlerts)
      .set(updates)
      .where(and(eq(priceAlerts.id, id), eq(priceAlerts.walletAddress, walletAddress)))
      .returning({ id: priceAlerts.id, status: priceAlerts.status });

    if (updated.length === 0) {
      return NextResponse.json({ error: "Alert not found for this wallet." }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id: updated[0].id, status: updated[0].status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update price alert.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const { searchParams } = new URL(req.url);
  const wallet = (searchParams.get("wallet") || "").trim();
  const id = (searchParams.get("id") || "").trim();

  if (!isValidSolanaAddress(wallet) || !id) {
    return NextResponse.json({ error: "Valid wallet and id params are required." }, { status: 400 });
  }

  try {
    const db = getDb();
    await db
      .delete(priceAlerts)
      .where(and(eq(priceAlerts.id, id), eq(priceAlerts.walletAddress, wallet)));

    return NextResponse.json({ deleted: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete price alert.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
