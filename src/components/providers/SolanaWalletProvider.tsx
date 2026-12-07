"use client";

import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { WalletReadyState, type Adapter, type WalletError, type WalletName } from "@solana/wallet-adapter-base";
import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter, SolflareWalletAdapter } from "@solana/wallet-adapter-wallets";
import {
  SolanaMobileWalletAdapter,
  SolanaMobileWalletAdapterWalletName,
  createDefaultAddressSelector,
  createDefaultAuthorizationResultCache,
  createDefaultWalletNotFoundHandler,
} from "@solana-mobile/wallet-adapter-mobile";
import { reportClientEvent } from "@/lib/telemetry";

import "@solana/wallet-adapter-react-ui/styles.css";

const MAINNET_ENDPOINT =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://solana-rpc.publicnode.com";

const LAST_WALLET_KEY = "sapa.lastWalletName";

/**
 * Clear persisted reconnect preference when the user explicitly clicks Disconnect.
 */
export function markExplicitWalletDisconnect(): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(LAST_WALLET_KEY);
    }
  } catch {
    // Ignore storage access restrictions
  }
}

function isAndroidChromeBrowser(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const isAndroid = /android/i.test(ua);
  const isWebView = /(WebView|Version\/.+Chrome\/\d+\.|; wv\))/i.test(ua);
  return isAndroid && !isWebView && window.isSecureContext;
}

/**
 * Keeps mobile/in-app browser wallet sessions connected across app switches and tab sleep
 * unless the user explicitly clicked Disconnect.
 */
function WalletSessionGuard() {
  const { connected, connecting, wallet, wallets, select } = useWallet();
  const lastReconnectAtRef = useRef(0);

  useEffect(() => {
    if (!connected || !wallet?.adapter.name) return;
    try {
      window.localStorage.setItem(LAST_WALLET_KEY, wallet.adapter.name);
    } catch {
      // Ignore storage access restrictions
    }
  }, [connected, wallet?.adapter.name]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const tryRestoreSession = () => {
      if (document.visibilityState === "hidden") return;
      if (connected || connecting) return;

      const now = Date.now();
      if (now - lastReconnectAtRef.current < 6_000) return;

      let savedName: string | null = null;
      try {
        savedName = window.localStorage.getItem(LAST_WALLET_KEY);
      } catch {
        return;
      }
      if (!savedName) return;

      const target = wallets.find((w) => w.adapter.name === savedName);
      if (!target) return;

      const isEligible =
        target.readyState === WalletReadyState.Installed ||
        (target.adapter.name === SolanaMobileWalletAdapterWalletName &&
          target.readyState === WalletReadyState.Loadable);

      if (!isEligible) return;

      lastReconnectAtRef.current = now;
      if (!wallet || wallet.adapter.name !== savedName) {
        select(savedName as WalletName);
      } else {
        const autoConnectable = target.adapter as {
          autoConnect?: () => Promise<void>;
        };
        void autoConnectable.autoConnect?.().catch(() => {});
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        tryRestoreSession();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", tryRestoreSession);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", tryRestoreSession);
    };
  }, [connected, connecting, select, wallet, wallets]);

  return null;
}

/**
 * Configures Solana Mainnet-Beta RPC and desktop/mobile wallet adapters for SAPA.
 */
export function SolanaWalletProvider({ children }: { children: React.ReactNode }) {
  const wallets = useMemo(() => {
    const list: Array<
      PhantomWalletAdapter | SolflareWalletAdapter | SolanaMobileWalletAdapter
    > = [new PhantomWalletAdapter(), new SolflareWalletAdapter()];

    if (isAndroidChromeBrowser()) {
      list.unshift(
        new SolanaMobileWalletAdapter({
          addressSelector: createDefaultAddressSelector(),
          appIdentity: {
            name: "SAPA",
            uri: window.location.origin,
            icon: "/brand/sapa-icon-512.png",
          },
          authorizationResultCache: createDefaultAuthorizationResultCache(),
          chain: "solana:mainnet",
          onWalletNotFound: createDefaultWalletNotFoundHandler(),
        })
      );
    }

    return list;
  }, []);

  const onError = useCallback((error: WalletError, adapter?: Adapter) => {
    if (process.env.NODE_ENV !== "production") {
      console.warn("Solana wallet adapter error:", error.message);
    }
    if (!/User rejected|rejected|cancelled|declined|4001/i.test(error.message || "")) {
      reportClientEvent({
        kind: "wallet_error",
        code: error.name || "WalletError",
        message: error.message || error.name || "Unknown wallet adapter error",
        walletName: adapter?.name ?? null,
        walletAddress: adapter?.publicKey?.toBase58() ?? null,
      });
    }
  }, []);

  return (
    <ConnectionProvider endpoint={MAINNET_ENDPOINT}>
      <WalletProvider wallets={wallets} autoConnect onError={onError}>
        <WalletSessionGuard />
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
