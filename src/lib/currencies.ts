export type FiatCurrencyCode =
  | "NGN"
  | "USD"
  | "EUR"
  | "GBP"
  | "PHP"
  | "CAD"
  | "AUD"
  | "MYR";

export interface CurrencyMeta {
  code: FiatCurrencyCode;
  symbol: string;
  name: string;
  locale: string;
  coingeckoId: Lowercase<FiatCurrencyCode>;
}

export const SUPPORTED_CURRENCIES: readonly CurrencyMeta[] = [
  { code: "NGN", symbol: "₦", name: "Nigerian Naira", locale: "en-NG", coingeckoId: "ngn" },
  { code: "USD", symbol: "$", name: "US Dollar", locale: "en-US", coingeckoId: "usd" },
  { code: "EUR", symbol: "€", name: "Euro", locale: "en-IE", coingeckoId: "eur" },
  { code: "GBP", symbol: "£", name: "British Pound", locale: "en-GB", coingeckoId: "gbp" },
  { code: "PHP", symbol: "₱", name: "Philippine Peso", locale: "en-PH", coingeckoId: "php" },
  { code: "CAD", symbol: "CA$", name: "Canadian Dollar", locale: "en-CA", coingeckoId: "cad" },
  { code: "AUD", symbol: "A$", name: "Australian Dollar", locale: "en-AU", coingeckoId: "aud" },
  { code: "MYR", symbol: "RM", name: "Malaysian Ringgit", locale: "en-MY", coingeckoId: "myr" },
] as const;

export const CURRENCY_MAP: Record<FiatCurrencyCode, CurrencyMeta> = Object.fromEntries(
  SUPPORTED_CURRENCIES.map((currency) => [currency.code, currency])
) as Record<FiatCurrencyCode, CurrencyMeta>;

export function isSupportedCurrency(value: string): value is FiatCurrencyCode {
  return value in CURRENCY_MAP;
}

/**
 * Format a numeric amount in the user's selected local fiat currency.
 */
export function formatFiat(amount: number, currencyCode: FiatCurrencyCode): string {
  const meta = CURRENCY_MAP[currencyCode];
  return new Intl.NumberFormat(meta.locale, {
    style: "currency",
    currency: meta.code,
    maximumFractionDigits: Math.abs(amount) >= 1000 ? 0 : 2,
  }).format(amount);
}

/**
 * Format token prices across sub-cent meme tokens ($0.000456) up to full-dollar equities.
 */
export function formatTokenPrice(amount: number, currencyCode: FiatCurrencyCode): string {
  const meta = CURRENCY_MAP[currencyCode];
  const abs = Math.abs(amount);
  if (abs === 0) return formatFiat(0, currencyCode);
  if (abs >= 1) {
    return new Intl.NumberFormat(meta.locale, {
      style: "currency",
      currency: meta.code,
      maximumFractionDigits: abs >= 10_000 ? 0 : 2,
    }).format(amount);
  }
  if (abs >= 0.01) {
    return new Intl.NumberFormat(meta.locale, {
      style: "currency",
      currency: meta.code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(amount);
  }
  return new Intl.NumberFormat(meta.locale, {
    style: "currency",
    currency: meta.code,
    maximumSignificantDigits: 3,
    maximumFractionDigits: 8,
  }).format(amount);
}

/**
 * Format USD liquidity or volume compactly for mobile cards ($1.4M, $320K).
 */
export function formatCompactUsd(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${Math.round(value)}`;
}
