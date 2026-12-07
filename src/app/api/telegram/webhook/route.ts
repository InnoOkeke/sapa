import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { priceAlerts, telegramLinks } from "@/db/schema";
import { formatUsdCompactPrice, parseTelegramStartCommand } from "@/lib/alerts";
import { isValidSolanaAddress } from "@/lib/server/solana";
import { isTelegramConfigured, sendTelegramMessage } from "@/lib/server/telegram";

interface TelegramUpdate {
  message?: {
    chat?: { id?: number | string };
    from?: { username?: string };
    text?: string;
  };
}

export async function POST(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (secret) {
    const headerToken = req.headers.get("x-telegram-bot-api-secret-token");
    if (headerToken !== secret) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  try {
    const update = (await req.json().catch(() => null)) as TelegramUpdate | null;
    const chatIdRaw = update?.message?.chat?.id;
    const text = update?.message?.text || "";
    if (!chatIdRaw || !text) {
      return NextResponse.json({ ok: true });
    }

    const chatId = String(chatIdRaw);
    const username = update?.message?.from?.username || null;
    const parsed = parseTelegramStartCommand(text);

    if (!parsed.command) {
      return NextResponse.json({ ok: true });
    }

    const db = getDb();

    if (parsed.command === "start") {
      if (parsed.arg && isValidSolanaAddress(parsed.arg)) {
        await db
          .insert(telegramLinks)
          .values({
            walletAddress: parsed.arg,
            chatId,
            telegramUsername: username,
          })
          .onConflictDoUpdate({
            target: telegramLinks.walletAddress,
            set: {
              chatId,
              telegramUsername: username,
              linkedAt: new Date(),
            },
          });

        if (isTelegramConfigured()) {
          await sendTelegramMessage(
            chatId,
            `✅ Linked Telegram to SAPA wallet ${parsed.arg.slice(0, 6)}...${parsed.arg.slice(
              -4
            )}.\nYou'll receive instant Solana price alerts here. Send /alerts anytime to check active targets.`
          );
        }
      } else if (isTelegramConfigured()) {
        await sendTelegramMessage(
          chatId,
          `👋 Welcome to SAPA Price Alerts!\nYour Telegram Chat ID is: ${chatId}\n\nPaste this ID in SAPA Markets -> Watchlist (or tap the Bell icon) to connect your wallet, or tap "Open Bot" inside SAPA for 1-click linking.`
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (parsed.command === "alerts") {
      const links = await db
        .select({ walletAddress: telegramLinks.walletAddress })
        .from(telegramLinks)
        .where(eq(telegramLinks.chatId, chatId))
        .limit(5);

      if (links.length === 0) {
        if (isTelegramConfigured()) {
          await sendTelegramMessage(
            chatId,
            `No SAPA wallet is linked to Chat ID ${chatId} yet. Paste ${chatId} in SAPA Markets -> Watchlist (or tap the Bell icon).`
          );
        }
        return NextResponse.json({ ok: true });
      }

      const active = await db
        .select()
        .from(priceAlerts)
        .where(
          and(
            eq(priceAlerts.walletAddress, links[0].walletAddress),
            eq(priceAlerts.status, "ACTIVE")
          )
        )
        .orderBy(desc(priceAlerts.createdAt))
        .limit(15);

      if (isTelegramConfigured()) {
        if (active.length === 0) {
          await sendTelegramMessage(
            chatId,
            "You have 0 active SAPA price alerts right now. Create one on any asset page in SAPA."
          );
        } else {
          const lines = active.map(
            (a) =>
              `• ${a.symbol} ${a.direction === "above" ? "📈 ≥" : "📉 ≤"} ${formatUsdCompactPrice(
                a.targetPriceUsd
              )}`
          );
          await sendTelegramMessage(chatId, `🔔 Active SAPA Alerts:\n${lines.join("\n")}`);
        }
      }
      return NextResponse.json({ ok: true });
    }

    if (parsed.command === "unlink") {
      await db.delete(telegramLinks).where(eq(telegramLinks.chatId, chatId));
      if (isTelegramConfigured()) {
        await sendTelegramMessage(chatId, "Unlinked this Telegram chat from SAPA Price Alerts.");
      }
      return NextResponse.json({ ok: true });
    }

    if (parsed.command === "help" && isTelegramConfigured()) {
      await sendTelegramMessage(
        chatId,
        "SAPA Price Alerts commands:\n/start - Get your Chat ID or link wallet\n/alerts - List active price alerts\n/unlink - Disconnect this chat"
      );
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: true });
  }
}
