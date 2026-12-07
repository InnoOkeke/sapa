"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Loader2,
  LogOut,
  Wallet,
} from "lucide-react";
import { markExplicitWalletDisconnect } from "@/components/providers/SolanaWalletProvider";
import { WalletPickerModal } from "@/components/wallet/WalletPickerModal";
import { cn, shortenAddress } from "@/lib/utils";

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * Custom Warm-Beige Solana wallet connect button & account menu replacing
 * the clunky default WalletMultiButton.
 */
export function WalletConnectButton() {
  const mounted = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  const { publicKey, wallet, connected, connecting, disconnect } = useWallet();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    const handleClickOutside = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };

    document.addEventListener("pointerdown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  if (!mounted) {
    return (
      <button
        type="button"
        disabled
        className="sapa-btn-primary h-9 min-h-[36px] px-3 text-xs sm:h-10 sm:min-h-[40px] sm:px-4 sm:text-[13px]"
      >
        <Wallet className="h-3.5 w-3.5" />
        <span className="sm:hidden">Connect</span>
        <span className="hidden sm:inline">Connect Wallet</span>
      </button>
    );
  }

  if (connecting) {
    return (
      <>
        <button
          type="button"
          onClick={() => {
            void disconnect().catch(() => {});
            setPickerOpen(true);
          }}
          title="Tap to switch wallet or retry connection"
          className="sapa-btn-primary h-9 min-h-[36px] px-3 text-xs opacity-90 sm:h-10 sm:min-h-[40px] sm:px-4 sm:text-[13px]"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Connecting...</span>
        </button>
        <WalletPickerModal open={pickerOpen} onClose={() => setPickerOpen(false)} />
      </>
    );
  }

  if (!connected || !publicKey) {
    return (
      <>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="sapa-btn-primary h-9 min-h-[36px] px-3 text-xs sm:h-10 sm:min-h-[40px] sm:px-4 sm:text-[13px]"
        >
          <Wallet className="h-3.5 w-3.5" />
          <span className="sm:hidden">Connect</span>
          <span className="hidden sm:inline">Connect Wallet</span>
        </button>
        <WalletPickerModal open={pickerOpen} onClose={() => setPickerOpen(false)} />
      </>
    );
  }

  const address = publicKey.toBase58();
  const walletName = wallet?.adapter.name || "Solana Wallet";
  const walletIcon = wallet?.adapter.icon;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[#DDD4C0] bg-[#FBF9F4] px-2.5 text-xs font-semibold text-[#181613] shadow-[0_1px_4px_rgba(24,22,19,0.05)] transition hover:border-[#1B4332]/45 hover:bg-[#EFE9DC] sm:h-10 sm:gap-2 sm:px-3"
      >
        <span
          className={cn(
            "h-2 w-2 rounded-full bg-[#156141]",
            walletIcon && "hidden sm:inline-block"
          )}
          aria-hidden="true"
        />
        {walletIcon && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={walletIcon}
            alt={walletName}
            className="h-4 w-4 rounded-full object-contain"
          />
        )}
        <span className="font-mono-num font-bold sm:hidden">
          {shortenAddress(address, 3)}
        </span>
        <span className="font-mono-num hidden font-bold sm:inline">
          {shortenAddress(address, 4)}
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 text-[#655F56] transition-transform duration-150",
            menuOpen && "rotate-180"
          )}
        />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-60 max-w-[calc(100vw-24px)] rounded-3xl border border-[#E5DEC9] bg-[#FBF9F4] p-2 shadow-[0_14px_34px_rgba(24,22,19,0.12)]"
        >
          <div className="mb-1.5 rounded-2xl bg-[#F4EFE6] px-3 py-2.5">
            <p className="text-[11px] font-semibold text-[#655F56]">{walletName}</p>
            <p className="font-mono-num mt-0.5 text-xs font-bold text-[#181613]">
              {shortenAddress(address, 6)}
            </p>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={handleCopy}
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-2xl px-3 py-2.5 text-xs font-semibold text-[#181613] transition hover:bg-[#EAE2D3]/70"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#156141]" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-[#655F56]" />
            )}
            <span>{copied ? "Copied address!" : "Copy address"}</span>
          </button>

          <a
            role="menuitem"
            href={`https://solscan.io/account/${address}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setMenuOpen(false)}
            className="flex w-full items-center gap-2.5 rounded-2xl px-3 py-2.5 text-xs font-semibold text-[#181613] transition hover:bg-[#EAE2D3]/70"
          >
            <ExternalLink className="h-3.5 w-3.5 text-[#655F56]" />
            <span>View on Solscan</span>
          </a>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              setPickerOpen(true);
            }}
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-2xl px-3 py-2.5 text-xs font-semibold text-[#181613] transition hover:bg-[#EAE2D3]/70"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-[#655F56]" />
            <span>Switch wallet</span>
          </button>

          <div className="my-1 border-t border-[#E5DEC9]" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              markExplicitWalletDisconnect();
              void disconnect();
            }}
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-2xl px-3 py-2.5 text-xs font-semibold text-[#A62626] transition hover:bg-[#F7E2E0]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Disconnect</span>
          </button>
        </div>
      )}

      <WalletPickerModal open={pickerOpen} onClose={() => setPickerOpen(false)} />
    </div>
  );
}
