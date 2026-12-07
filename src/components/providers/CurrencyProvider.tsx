"use client";

import React, { createContext, useContext, useSyncExternalStore } from "react";
import {
  CURRENCY_MAP,
  type CurrencyMeta,
  type FiatCurrencyCode,
  isSupportedCurrency,
} from "@/lib/currencies";

const STORAGE_KEY = "sapa.preferredCurrency";
const CURRENCY_EVENT = "sapa:currency-change";

interface CurrencyContextValue {
  currency: FiatCurrencyCode;
  currencyMeta: CurrencyMeta;
  setCurrency: (next: FiatCurrencyCode) => void;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

function subscribe(callback: () => void): () => void {
  const handleChange = () => callback();
  window.addEventListener("storage", handleChange);
  window.addEventListener(CURRENCY_EVENT, handleChange);
  return () => {
    window.removeEventListener("storage", handleChange);
    window.removeEventListener(CURRENCY_EVENT, handleChange);
  };
}

function getSnapshot(): FiatCurrencyCode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && isSupportedCurrency(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage access restrictions
  }
  return "USD";
}

function getServerSnapshot(): FiatCurrencyCode {
  return "USD";
}

/**
 * Provides the user's preferred local fiat currency across the app.
 */
export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const currency = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setCurrency = (next: FiatCurrencyCode) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
      window.dispatchEvent(new Event(CURRENCY_EVENT));
    } catch {
      // Ignore storage access restrictions
    }
  };

  return (
    <CurrencyContext.Provider
      value={{
        currency,
        currencyMeta: CURRENCY_MAP[currency],
        setCurrency,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    throw new Error("useCurrency must be used within a CurrencyProvider");
  }
  return ctx;
}
