export type AlertDirection = "above" | "below";

export type AlertStatus = "ACTIVE" | "TRIGGERED" | "PAUSED";

export interface PriceAlertItem {
  id: string;
  walletAddress: string;
  mint: string;
  assetKind: "token" | "stock" | "commodity";
  symbol: string;
  name: string;
  imageUrl: string | null;
  direction: AlertDirection;
  targetPriceUsd: number;
  fiatCurrency: string;
  targetPriceFiat: number | null;
  status: AlertStatus;
  triggeredPriceUsd: number | null;
  lastError: string | null;
  createdAt: string;
  triggeredAt: string | null;
}

export interface TelegramLinkSummary {
  linked: boolean;
  chatId: string | null;
  telegramUsername: string | null;
  linkedAt: string | null;
  botConfigured: boolean;
  botUsername: string | null;
}

export function shouldTriggerPriceAlert(
  alert: {
    direction: AlertDirection;
    targetPriceUsd: number;
    status: AlertStatus;
  },
  currentPriceUsd: number | null
): boolean {
  if (alert.status !== "ACTIVE") return false;
  if (
    currentPriceUsd === null ||
    !Number.isFinite(currentPriceUsd) ||
    currentPriceUsd <= 0 ||
    !Number.isFinite(alert.targetPriceUsd) ||
    alert.targetPriceUsd <= 0
  ) {
    return false;
  }

  if (alert.direction === "above") {
    return currentPriceUsd >= alert.targetPriceUsd;
  }
  return currentPriceUsd <= alert.targetPriceUsd;
}

export function formatUsdCompactPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return "$0.00";
  if (price >= 1) {
    return `$${price.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: price >= 100 ? 2 : 4,
    })}`;
  }
  if (price >= 0.01) {
    return `$${price.toFixed(4)}`;
  }
  return `$${price.toFixed(6)}`;
}

export function formatTelegramAlertMessage(params: {
  symbol: string;
  name: string;
  mint: string;
  assetKind: string;
  direction: AlertDirection;
  targetPriceUsd: number;
  triggeredPriceUsd: number;
  appUrl: string;
}): string {
  const {
    symbol,
    name,
    mint,
    assetKind,
    direction,
    targetPriceUsd,
    triggeredPriceUsd,
    appUrl,
  } = params;

  const icon = direction === "above" ? "📈" : "📉";
  const verb = direction === "above" ? "rose above" : "dropped below";
  const cleanBase = appUrl.replace(/\/$/, "");
  const detailUrl = `${cleanBase}/markets/${encodeURIComponent(mint)}?kind=${encodeURIComponent(
    assetKind
  )}`;

  return [
    `${icon} SAPA Price Alert: ${symbol} (${name})`,
    `${symbol} ${verb} your target of ${formatUsdCompactPrice(targetPriceUsd)}.`,
    `Live price: ${formatUsdCompactPrice(triggeredPriceUsd)}`,
    `Open in SAPA: ${detailUrl}`,
  ].join("\n");
}

export function parseTelegramStartCommand(text: string): {
  command: "start" | "alerts" | "unlink" | "help" | null;
  arg: string | null;
} {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) {
    return { command: null, arg: null };
  }

  const [rawCmd, ...rest] = trimmed.split(/\s+/);
  const cmdBase = rawCmd.slice(1).split("@")[0]?.toLowerCase() || "";
  const arg = rest.length > 0 ? rest.join(" ").trim() || null : null;

  if (cmdBase === "start") return { command: "start", arg };
  if (cmdBase === "alerts") return { command: "alerts", arg };
  if (cmdBase === "unlink") return { command: "unlink", arg };
  if (cmdBase === "help") return { command: "help", arg };
  return { command: null, arg: null };
}
