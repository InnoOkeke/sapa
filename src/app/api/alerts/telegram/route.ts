import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { telegramLinks } from "@/db/schema";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import { isValidSolanaAddress } from "@/lib/server/solana";
import { isTelegramConfigured, sendTelegramMessage } from "@/lib/server/telegram";

const TelegramActionSchema = z.object({
  walletAddress: z.string().refine(isValidSolanaAddress, "Invalid Solana wallet address."),
  action: z.enum(["link", "unlink", "test"]),
  chatId: z
    .string()
    .trim()
    .regex(/^-?\d{5,20}$/, "Chat ID must be numeric (5-20 digits).")
    .optional(),
  telegramUsername: z.string().trim().max(64).optional().nullable(),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(req, "telegram_link", 15, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  try {
    const body = await req.json();
    const parsed = TelegramActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid Telegram request." },
        { status: 400 }
      );
    }

    const { walletAddress, action, chatId, telegramUsername } = parsed.data;
    const db = getDb();

    if (action === "link") {
      if (!chatId) {
        return NextResponse.json({ error: "Telegram chatId is required." }, { status: 400 });
      }
      await db
        .insert(telegramLinks)
        .values({
          walletAddress,
          chatId,
          telegramUsername: telegramUsername ?? null,
        })
        .onConflictDoUpdate({
          target: telegramLinks.walletAddress,
          set: {
            chatId,
            telegramUsername: telegramUsername ?? null,
            linkedAt: new Date(),
          },
        });
      return NextResponse.json({ ok: true, chatId });
    }

    if (action === "unlink") {
      await db.delete(telegramLinks).where(eq(telegramLinks.walletAddress, walletAddress));
      return NextResponse.json({ ok: true });
    }

    // action === "test"
    if (!isTelegramConfigured()) {
      return NextResponse.json(
        {
          error:
            "TELEGRAM_BOT_TOKEN is not configured on the server yet. Alerts still run via cron and appear in Pocket.",
        },
        { status: 400 }
      );
    }

    let resolvedChatId = chatId || null;
    if (!resolvedChatId) {
      const existing = await db
        .select({ chatId: telegramLinks.chatId })
        .from(telegramLinks)
        .where(eq(telegramLinks.walletAddress, walletAddress))
        .limit(1);
      resolvedChatId = existing[0]?.chatId ?? null;
    }

    if (!resolvedChatId) {
      return NextResponse.json(
        { error: "Link your Telegram Chat ID first before sending a test ping." },
        { status: 400 }
      );
    }

    const sent = await sendTelegramMessage(
      resolvedChatId,
      "✅ SAPA Price Alerts connected! You'll get instant alerts here when your Solana targets hit."
    );
    if (!sent.ok) {
      return NextResponse.json(
        { error: sent.error || "Failed to send Telegram test message." },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Telegram action failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
