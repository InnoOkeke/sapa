import { eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { priceAlerts, telegramLinks } from "@/db/schema";
import {
  formatTelegramAlertMessage,
  resolveAlertAppUrl,
  shouldTriggerPriceAlert,
  type AlertDirection,
  type AlertStatus,
} from "@/lib/alerts";
import { getMultiFiatRates, getOnchainTokenPrices } from "@/lib/server/coingecko";
import { USDC_MINT, WSOL_MINT } from "@/lib/server/solana";
import { isTelegramConfigured, sendTelegramMessage } from "@/lib/server/telegram";

function isAuthorizedCronRequest(req: Request): boolean {
  if (req.headers.get("x-sapa-cron-internal") === "1") {
    return true;
  }
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

export async function POST(req: Request) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = getDb();
    const activeAlerts = await db
      .select()
      .from(priceAlerts)
      .where(eq(priceAlerts.status, "ACTIVE"))
      .limit(200);

    const botConfigured = isTelegramConfigured();
    if (activeAlerts.length === 0) {
      return NextResponse.json({
        ok: true,
        checked: 0,
        triggered: 0,
        notified: 0,
        botConfigured,
      });
    }

    const uniqueMints = Array.from(new Set(activeAlerts.map((a) => a.mint)));
    const pricesMap = await getOnchainTokenPrices(uniqueMints);

    let fallbackRates: Awaited<ReturnType<typeof getMultiFiatRates>> | null = null;
    const needsFallbackBase =
      (uniqueMints.includes(WSOL_MINT) && pricesMap[WSOL_MINT]?.priceUsd === null) ||
      (uniqueMints.includes(USDC_MINT) && pricesMap[USDC_MINT]?.priceUsd === null);
    if (needsFallbackBase) {
      fallbackRates = await getMultiFiatRates().catch(() => null);
    }

    const uniqueWallets = Array.from(new Set(activeAlerts.map((a) => a.walletAddress)));
    const links =
      uniqueWallets.length > 0
        ? await db
            .select()
            .from(telegramLinks)
            .where(inArray(telegramLinks.walletAddress, uniqueWallets))
        : [];
    const linkByWallet = new Map(links.map((l) => [l.walletAddress, l.chatId]));

    const appUrl = resolveAlertAppUrl({
      headerUrl: req.headers.get("x-sapa-app-url"),
      requestUrl: req.url,
      envAppUrl: process.env["APP_URL"],
    });

    let triggeredCount = 0;
    let notifiedCount = 0;

    for (const alert of activeAlerts) {
      const priceFromOnchain = pricesMap[alert.mint]?.priceUsd ?? null;
      const fallbackPrice =
        alert.mint === WSOL_MINT
          ? fallbackRates?.solUsd ?? null
          : alert.mint === USDC_MINT
          ? fallbackRates?.usdcUsd ?? null
          : null;
      const livePrice = priceFromOnchain ?? fallbackPrice;

      const direction: AlertDirection = alert.direction === "below" ? "below" : "above";
      const status: AlertStatus =
        alert.status === "TRIGGERED" || alert.status === "PAUSED" ? alert.status : "ACTIVE";

      if (
        !shouldTriggerPriceAlert(
          { direction, targetPriceUsd: alert.targetPriceUsd, status },
          livePrice
        ) ||
        livePrice === null
      ) {
        continue;
      }

      triggeredCount++;
      const chatId = alert.telegramChatId || linkByWallet.get(alert.walletAddress) || null;
      let lastError: string | null = null;

      if (chatId && botConfigured) {
        const message = formatTelegramAlertMessage({
          symbol: alert.symbol,
          name: alert.name,
          mint: alert.mint,
          assetKind: alert.assetKind,
          direction,
          targetPriceUsd: alert.targetPriceUsd,
          triggeredPriceUsd: livePrice,
          appUrl,
        });
        const sendResult = await sendTelegramMessage(chatId, message);
        if (sendResult.ok) {
          notifiedCount++;
        } else {
          lastError = sendResult.error || "Telegram delivery failed.";
        }
      } else if (!chatId) {
        lastError = "No Telegram chat linked; recorded trigger in Pocket.";
      } else {
        lastError = "TELEGRAM_BOT_TOKEN not configured; recorded trigger in Pocket.";
      }

      await db
        .update(priceAlerts)
        .set({
          status: "TRIGGERED",
          triggeredPriceUsd: livePrice,
          triggeredAt: new Date(),
          lastError,
        })
        .where(eq(priceAlerts.id, alert.id));
    }

    return NextResponse.json({
      ok: true,
      checked: activeAlerts.length,
      triggered: triggeredCount,
      notified: notifiedCount,
      botConfigured,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Cron alert evaluation failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
