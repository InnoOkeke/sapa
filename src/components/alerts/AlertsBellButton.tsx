"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { ArrowUpRight, Bell, Wallet, X } from "lucide-react";
import { AlertsPanel } from "@/components/alerts/AlertsPanel";
import { useCurrency } from "@/components/providers/CurrencyProvider";
import { readClientCache, writeClientCache } from "@/lib/client-cache";
import type { MultiFiatRates, PriceAlertItem } from "@/lib/types";
import { cn } from "@/lib/utils";

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function AlertsBellButton() {
  const mounted = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  const { publicKey, connected } = useWallet();
  const { currency } = useCurrency();

  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<{ active: number; triggered: number }>({
    active: 0,
    triggered: 0,
  });
  const [rates, setRates] = useState<MultiFiatRates | null>(() =>
    readClientCache<MultiFiatRates>("rates")
  );

  const walletAddress = connected && publicKey ? publicKey.toBase58() : "";

  const handleAlertsUpdated = useCallback(
    (nextCounts: { active: number; triggered: number }) => {
      setCounts(nextCounts);
    },
    []
  );

  useEffect(() => {
    if (!walletAddress) {
      return;
    }
    let cancelled = false;
    Promise.resolve().then(async () => {
      try {
        const res = await fetch(
          `/api/alerts?wallet=${encodeURIComponent(walletAddress)}`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { alerts?: PriceAlertItem[] };
        if (cancelled) return;
        const list = json.alerts || [];
        setCounts({
          active: list.filter((a) => a.status === "ACTIVE").length,
          triggered: list.filter((a) => a.status === "TRIGGERED").length,
        });
      } catch {
        // Ignore background bell count fetch failures
      }
    });
    return () => {
      cancelled = true;
    };
  }, [walletAddress]);

  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open || rates) return;
    let cancelled = false;
    Promise.resolve().then(async () => {
      try {
        const res = await fetch("/api/rates");
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as MultiFiatRates;
        if (!cancelled) {
          setRates(json);
          writeClientCache("rates", json, 60_000);
        }
      } catch {
        // Ignore silent FX error; falls back to 1
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, rates]);

  if (!mounted) {
    return (
      <button
        type="button"
        aria-label="Price Alerts"
        disabled
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#DDD4C0] bg-[#FBF9F4] text-[#655F56] sm:h-10 sm:w-10"
      >
        <Bell className="h-4 w-4" />
      </button>
    );
  }

  const badgeCount = !walletAddress
    ? 0
    : counts.triggered > 0
    ? counts.triggered
    : counts.active;
  const fx = rates?.usdToFiat[currency] ?? 1;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open Price Alerts"
        title="Price Alerts & Telegram Bot"
        className="relative inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#DDD4C0] bg-[#FBF9F4] text-[#181613] shadow-[0_1px_4px_rgba(24,22,19,0.05)] transition hover:border-[#1B4332]/45 hover:bg-[#EFE9DC] sm:h-10 sm:w-10"
      >
        <Bell className="h-4 w-4 text-[#1B4332]" />
        {badgeCount > 0 && (
          <span
            className={cn(
              "font-mono-num absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-extrabold text-[#FBF9F4]",
              counts.triggered > 0 ? "bg-[#A62626]" : "bg-[#1B4332]"
            )}
          >
            {badgeCount > 9 ? "9+" : badgeCount}
          </span>
        )}
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end justify-center overflow-hidden bg-[#181613]/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Price Alerts"
            onClick={() => setOpen(false)}
          >
            <div
              className="sapa-card max-h-[85dvh] w-full max-w-lg overflow-y-auto overflow-x-hidden rounded-t-3xl rounded-b-none p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl sm:p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-4 flex items-center justify-between gap-2">
                <Link
                  href="/markets?tab=watchlist"
                  onClick={() => setOpen(false)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#F4EFE6] px-3 py-1 text-xs font-bold text-[#1B4332] hover:border-[#1B4332]/40"
                >
                  Watchlist
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close Price Alerts"
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#E5DEC9] bg-[#F4EFE6] text-[#655F56] hover:text-[#181613]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {!walletAddress ? (
                <div className="rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6]/70 p-6 text-center">
                  <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EAE2D3] text-[#1B4332]">
                    <Wallet className="h-5 w-5" />
                  </div>
                  <p className="font-display mt-3 text-base font-bold text-[#181613]">
                    Connect your wallet for Price Alerts
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#655F56]">
                    Save target alerts on any Solana token, US stock, or commodity and receive
                    instant DMs from{" "}
                    <span className="font-semibold text-[#1B4332]">@SapaAlertBot</span>.
                  </p>
                </div>
              ) : (
                <AlertsPanel
                  walletAddress={walletAddress}
                  currency={currency}
                  fx={fx}
                  embedded
                  onAlertsUpdated={handleAlertsUpdated}
                />
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
