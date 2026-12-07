"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bell,
  CheckCircle2,
  ExternalLink,
  Pause,
  Play,
  Send,
  Trash2,
} from "lucide-react";
import { formatUsdCompactPrice, type PriceAlertItem, type TelegramLinkSummary } from "@/lib/alerts";
import { formatTokenPrice, type FiatCurrencyCode } from "@/lib/currencies";
import { cn } from "@/lib/utils";

export function AlertsPanel({
  walletAddress,
  currency,
  fx,
  embedded = false,
  onAlertsUpdated,
}: {
  walletAddress: string;
  currency: FiatCurrencyCode;
  fx: number;
  embedded?: boolean;
  onAlertsUpdated?: (counts: { active: number; triggered: number }) => void;
}) {
  const [alerts, setAlerts] = useState<PriceAlertItem[]>([]);
  const [telegram, setTelegram] = useState<TelegramLinkSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [chatIdInput, setChatIdInput] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const notifyCounts = useCallback(
    (list: PriceAlertItem[]) => {
      onAlertsUpdated?.({
        active: list.filter((a) => a.status === "ACTIVE").length,
        triggered: list.filter((a) => a.status === "TRIGGERED").length,
      });
    },
    [onAlertsUpdated]
  );

  const fetchAlerts = useCallback(
    async (addr: string) => {
      if (!addr) return;
      setLoading(true);
      try {
        const res = await fetch(`/api/alerts?wallet=${encodeURIComponent(addr)}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          alerts?: PriceAlertItem[];
          telegram?: TelegramLinkSummary;
        };
        const nextList = json.alerts || [];
        setAlerts(nextList);
        setTelegram(json.telegram || null);
        notifyCounts(nextList);
      } finally {
        setLoading(false);
      }
    },
    [notifyCounts]
  );

  useEffect(() => {
    if (!walletAddress) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchAlerts(walletAddress);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchAlerts, walletAddress]);

  const handleTelegramAction = async (action: "link" | "unlink" | "test") => {
    setBusyAction(`tg-${action}`);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/alerts/telegram", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          walletAddress,
          action,
          chatId: action === "link" ? chatIdInput.trim() : undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Telegram request failed.");
      }
      if (action === "link") {
        setChatIdInput("");
        setStatusMsg({ kind: "ok", text: "Telegram Chat ID linked to your wallet." });
      } else if (action === "unlink") {
        setStatusMsg({ kind: "ok", text: "Telegram chat unlinked." });
      } else {
        setStatusMsg({ kind: "ok", text: "Test ping delivered to Telegram!" });
      }
      await fetchAlerts(walletAddress);
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text: err instanceof Error ? err.message : "Telegram action failed.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleAlert = async (alert: PriceAlertItem) => {
    const nextStatus = alert.status === "ACTIVE" ? "PAUSED" : "ACTIVE";
    setBusyAction(`toggle-${alert.id}`);
    try {
      const res = await fetch("/api/alerts", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ walletAddress, id: alert.id, status: nextStatus }),
      });
      if (res.ok) {
        await fetchAlerts(walletAddress);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteAlert = async (id: string) => {
    setBusyAction(`del-${id}`);
    try {
      const res = await fetch(
        `/api/alerts?wallet=${encodeURIComponent(walletAddress)}&id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        const nextList = alerts.filter((a) => a.id !== id);
        setAlerts(nextList);
        notifyCounts(nextList);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const safeFx = fx > 0 ? fx : 1;
  const activeCount = alerts.filter((a) => a.status === "ACTIVE").length;
  const deepLinkUrl =
    telegram?.botUsername && walletAddress
      ? `https://t.me/${telegram.botUsername}?start=${encodeURIComponent(walletAddress)}`
      : null;

  return (
    <section
      className={cn(
        "space-y-3.5",
        !embedded && "sapa-card-soft p-5"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-[#1B4332]" />
          <h2 className="font-display text-base font-bold text-[#181613]">
            Price Alerts
          </h2>
        </div>
        <span className="font-mono-num rounded-full bg-[#EAE2D3] px-2.5 py-0.5 text-[11px] font-semibold text-[#181613]">
          {activeCount} active
        </span>
      </div>

      {/* Telegram Link Card */}
      <div className="rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4] p-3.5 text-xs">
        {telegram?.linked ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold text-[#156141]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Telegram Connected
                {telegram.telegramUsername ? ` (@${telegram.telegramUsername})` : ""}
              </span>
              <span className="font-mono-num text-[11px] text-[#655F56]">
                ID: {telegram.chatId}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleTelegramAction("test")}
                disabled={busyAction !== null}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#1B4332] px-3 py-1 text-[11px] font-bold text-[#FBF9F4] disabled:opacity-50"
              >
                <Send className="h-3 w-3" />
                {busyAction === "tg-test" ? "Sending..." : "Test Ping"}
              </button>
              <button
                type="button"
                onClick={() => void handleTelegramAction("unlink")}
                disabled={busyAction !== null}
                className="cursor-pointer rounded-full border border-[#E5DEC9] bg-[#F4EFE6] px-3 py-1 text-[11px] font-bold text-[#655F56] hover:text-[#A62626] disabled:opacity-50"
              >
                Unlink
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-[#181613]">Connect Telegram Alerts</p>
              {deepLinkUrl && (
                <a
                  href={deepLinkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-[#1B4332] px-3 py-1 text-[11px] font-bold text-[#FBF9F4]"
                >
                  Open Bot
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            <p className="text-[11px] leading-relaxed text-[#655F56] break-words">
              {telegram?.botUsername ? (
                <>
                  Tap <span className="font-semibold text-[#181613]">Open Bot</span> to link{" "}
                  <span className="font-semibold text-[#1B4332]">@{telegram.botUsername}</span>{" "}
                  in one click, or send <code className="font-mono-num">/start</code> and paste
                  your Chat ID below.
                </>
              ) : (
                <>
                  Message <span className="font-semibold text-[#181613]">@userinfobot</span> or
                  your SAPA bot with <code className="font-mono-num">/start</code>, then paste
                  your Chat ID below.
                </>
              )}{" "}
              Alerts are checked every 5 minutes by Cloudflare Cron.
            </p>
            <div className="flex min-w-0 items-center gap-2">
              <input
                type="text"
                value={chatIdInput}
                onChange={(e) => setChatIdInput(e.target.value)}
                placeholder="Chat ID (e.g. 123456789)"
                className="sapa-input font-mono-num min-w-0 flex-1 bg-[#F4EFE6]/60 px-3 py-1.5 text-xs text-[#181613]"
              />
              <button
                type="button"
                onClick={() => void handleTelegramAction("link")}
                disabled={!chatIdInput.trim() || busyAction !== null}
                className="sapa-btn-primary shrink-0 px-3.5 py-1.5 text-[11px] disabled:opacity-50"
              >
                {busyAction === "tg-link" ? "..." : "Link"}
              </button>
            </div>
          </div>
        )}

        {telegram && !telegram.botConfigured && (
          <p className="mt-2.5 rounded-xl bg-[#F8ECD6]/80 px-2.5 py-1.5 text-[11px] text-[#9A5B13]">
            Cron triggers save alerts in Pocket now; Telegram DMs activate automatically once{" "}
            <code className="font-mono-num">TELEGRAM_BOT_TOKEN</code> is configured on the
            Worker.
          </p>
        )}

        {statusMsg && (
          <p
            className={cn(
              "mt-2 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold",
              statusMsg.kind === "ok"
                ? "bg-[#E3F1E9] text-[#156141]"
                : "bg-[#F7E2E0] text-[#A62626]"
            )}
          >
            {statusMsg.text}
          </p>
        )}
      </div>

      {/* Alerts List */}
      {loading && alerts.length === 0 ? (
        <div className="h-16 animate-pulse rounded-2xl bg-[#EAE2D3]/70" />
      ) : alerts.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-[#E5DEC9] bg-[#F4EFE6]/50 px-3.5 py-4 text-center text-xs text-[#655F56]">
          No alerts yet. Open any token, stock, or commodity in Markets and tap{" "}
          <span className="font-bold text-[#181613]">Alert</span> to set one.
        </p>
      ) : (
        <div className="space-y-2">
          {alerts.map((a) => (
            <div
              key={a.id}
              className="flex items-center justify-between gap-2 rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6]/70 px-3.5 py-2.5 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Link
                    href={`/markets/${encodeURIComponent(a.mint)}?kind=${a.assetKind}`}
                    className="font-bold text-[#181613] hover:text-[#1B4332] hover:underline"
                  >
                    {a.symbol}
                  </Link>
                  <span className="font-mono-num text-[#655F56]">
                    {a.direction === "above" ? "≥" : "≤"}{" "}
                    {formatTokenPrice(a.targetPriceUsd * safeFx, currency)}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                      a.status === "ACTIVE"
                        ? "bg-[#E3F1E9] text-[#156141]"
                        : a.status === "TRIGGERED"
                        ? "bg-[#F8ECD6] text-[#9A5B13]"
                        : "bg-[#EAE2D3] text-[#655F56]"
                    )}
                  >
                    {a.status}
                  </span>
                </div>
                <p className="font-mono-num mt-0.5 text-[11px] text-[#655F56]">
                  Target: {formatUsdCompactPrice(a.targetPriceUsd)}
                  {a.triggeredPriceUsd !== null &&
                    ` · Hit at ${formatUsdCompactPrice(a.triggeredPriceUsd)}`}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleToggleAlert(a)}
                  disabled={busyAction === `toggle-${a.id}`}
                  title={
                    a.status === "ACTIVE"
                      ? "Pause alert"
                      : a.status === "TRIGGERED"
                      ? "Re-arm alert"
                      : "Resume alert"
                  }
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[#E5DEC9] bg-[#FBF9F4] text-[#1B4332] hover:border-[#1B4332] disabled:opacity-50"
                >
                  {a.status === "ACTIVE" ? (
                    <Pause className="h-3 w-3" />
                  ) : (
                    <Play className="h-3 w-3" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteAlert(a.id)}
                  disabled={busyAction === `del-${a.id}`}
                  aria-label={`Delete ${a.symbol} alert`}
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[#E5DEC9] bg-[#FBF9F4] text-[#655F56] hover:text-[#A62626] disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
