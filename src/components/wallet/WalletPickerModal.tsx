"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { Check, ExternalLink, Smartphone, Wallet, X } from "lucide-react";
import { cn } from "@/lib/utils";

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function WalletPickerModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const mounted = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  const { wallets, wallet: activeWallet, select } = useWallet();
  const [currentUrl] = useState<string>(() =>
    typeof window !== "undefined"
      ? window.location.href
      : "https://sapa.inno-okeke.workers.dev"
  );

  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open || !mounted || typeof document === "undefined") return null;

  const detectedWallets = wallets.filter(
    (w) => w.readyState === WalletReadyState.Installed
  );
  const mobileOrLoadableWallets = wallets.filter(
    (w) =>
      w.readyState !== WalletReadyState.Installed &&
      (w.readyState === WalletReadyState.Loadable ||
        w.adapter.name.toLowerCase().includes("mobile"))
  );

  const handleSelect = (name: WalletName) => {
    select(name);
    onClose();
  };

  const phantomDeepLink = `https://phantom.app/ul/browse/${encodeURIComponent(
    currentUrl
  )}?ref=${encodeURIComponent("https://sapa.inno-okeke.workers.dev")}`;
  const solflareDeepLink = `https://solflare.com/ul/v1/browse/${encodeURIComponent(
    currentUrl
  )}?ref=${encodeURIComponent("https://sapa.inno-okeke.workers.dev")}`;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-hidden bg-[#181613]/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Choose a Solana wallet"
      onClick={onClose}
    >
      <div
        className="sapa-card max-h-[85dvh] w-full max-w-md overflow-y-auto overflow-x-hidden rounded-t-3xl rounded-b-none p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#1B4332] text-[#FBF9F4]">
              <Wallet className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-base font-extrabold text-[#181613]">
                Connect Solana Wallet
              </h2>
              <p className="text-[11px] text-[#655F56]">
                Mainnet ready · Jupiter, Phantom, Solflare &amp; MWA
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallet picker"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#E5DEC9] bg-[#F4EFE6] text-[#655F56] hover:text-[#181613]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2">
          {detectedWallets.length > 0 && (
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#156141]">
              Detected on this device
            </p>
          )}
          {detectedWallets.map((w) => {
            const isSelected = activeWallet?.adapter.name === w.adapter.name;
            return (
              <button
                key={w.adapter.name}
                type="button"
                onClick={() => handleSelect(w.adapter.name)}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left transition",
                  isSelected
                    ? "border-[#1B4332] bg-[#E3F1E9]/60"
                    : "border-[#E5DEC9] bg-[#F4EFE6]/70 hover:border-[#1B4332]/45"
                )}
              >
                <div className="flex min-w-0 items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={w.adapter.icon}
                    alt={w.adapter.name}
                    className="h-7 w-7 shrink-0 rounded-full object-contain"
                  />
                  <span className="truncate text-sm font-bold text-[#181613]">
                    {w.adapter.name}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E3F1E9] px-2.5 py-0.5 text-[10px] font-bold text-[#156141]">
                  {isSelected && <Check className="h-3 w-3" />}
                  Ready
                </span>
              </button>
            );
          })}

          {mobileOrLoadableWallets.length > 0 && (
            <>
              <p className="pt-2 text-[10px] font-bold uppercase tracking-wider text-[#655F56]">
                Mobile &amp; Other Wallets
              </p>
              {mobileOrLoadableWallets.map((w) => (
                <button
                  key={w.adapter.name}
                  type="button"
                  onClick={() => handleSelect(w.adapter.name)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[#E5DEC9] bg-[#FBF9F4] px-3.5 py-3 text-left transition hover:border-[#1B4332]/45"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={w.adapter.icon}
                      alt={w.adapter.name}
                      className="h-7 w-7 shrink-0 rounded-full object-contain"
                    />
                    <span className="truncate text-sm font-bold text-[#181613]">
                      {w.adapter.name}
                    </span>
                  </div>
                  <span className="rounded-full bg-[#EAE2D3] px-2.5 py-0.5 text-[10px] font-bold text-[#655F56]">
                    Open
                  </span>
                </button>
              ))}
            </>
          )}
        </div>

        {/* Mobile Deep-Link Tip */}
        <div className="mt-4 rounded-2xl border border-[#E5DEC9] bg-[#F4EFE6]/85 p-3.5 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-[#181613]">
            <Smartphone className="h-3.5 w-3.5 text-[#1B4332]" />
            <span>Connecting on Mobile?</span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-[#655F56]">
            On Android Chrome, pick <strong className="text-[#181613]">Mobile Wallet Adapter</strong>{" "}
            to open Jupiter, Phantom, or Solflare. On iOS Safari, open SAPA inside your wallet
            browser:
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <a
              href={phantomDeepLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] px-3 py-1 text-[11px] font-bold text-[#1B4332] hover:border-[#1B4332]"
            >
              Open in Phantom
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={solflareDeepLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#FBF9F4] px-3 py-1 text-[11px] font-bold text-[#1B4332] hover:border-[#1B4332]"
            >
              Open in Solflare
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
