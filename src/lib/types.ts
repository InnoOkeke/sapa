import type { FiatCurrencyCode } from "@/lib/currencies";

export interface MultiFiatRates {
  updatedAt: string;
  solUsd: number;
  usdcUsd: number;
  usdToFiat: Record<FiatCurrencyCode, number>;
  solFiat: Record<FiatCurrencyCode, number>;
  usdcFiat: Record<FiatCurrencyCode, number>;
  sol24hChangePct: number | null;
}

export interface WalletHolding {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  decimals: number;
  uiAmount: number;
  rawAmount: string;
  priceUsd: number | null;
  valueUsd: number | null;
  change24hPct: number | null;
  liquidityUsd: number | null;
  category: "stock" | "crypto" | "stable";
  isToken2022: boolean;
}

export interface WalletTradeItem {
  id: string;
  txHash: string;
  timestamp: string;
  kind: "buy" | "sell" | "swap";
  fromTokenAddress: string;
  fromTokenSymbol: string | null;
  fromAmount: number;
  toTokenAddress: string;
  toTokenSymbol: string | null;
  toAmount: number;
  volumeUsd: number;
}

export interface WalletSummaryResponse {
  walletAddress: string;
  updatedAt: string;
  totalUsd: number;
  stocksUsd: number;
  cryptoUsd: number;
  stableUsd: number;
  holdings: WalletHolding[];
  pnl: {
    realizedUsd: number;
    unrealizedUsd: number;
    totalTokensTracked: number;
  };
  recentTrades: WalletTradeItem[];
  weeklyDigest: {
    headline: string;
    details: string;
    tradesLast7d: number;
    volume7dUsd: number;
    biggestHoldingSymbol: string | null;
  };
}

export type ShieldVerdict = "SAFE" | "CAUTION" | "AVOID";

export interface ShieldCheckRow {
  key: string;
  label: string;
  status: "good" | "warn" | "bad" | "unknown";
  value: string;
  explanation: string;
}

export interface TokenShieldReport {
  mint: string;
  name: string;
  symbol: string;
  decimals: number;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
  poolAddress: string | null;
  poolName: string | null;
  poolCreatedAt: string | null;
  gtScore: number | null;
  gtVerified: boolean;
  holdersCount: number | null;
  top10HolderPct: number | null;
  mintAuthority: string;
  freezeAuthority: string;
  isHoneypot: string;
  recentBuysCount: number;
  recentSellsCount: number;
  recentSellVolumeSharePct: number | null;
  verdict: ShieldVerdict;
  verdictTitle: string;
  verdictSummary: string;
  checks: ShieldCheckRow[];
  topHolders: Array<{
    rank: number;
    address: string;
    label: string | null;
    percentage: number;
    valueUsd: number | null;
  }>;
}

export interface TokenizedStockItem {
  id: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  solanaMint: string;
  issuer: string;
  assetClass: "equity" | "etf";
  referenceSymbol: string;
  referencePriceUsd: number | null;
  onchainPriceUsd: number | null;
  spreadPct: number | null;
  priceChange24hPct: number | null;
  marketCapUsd: number | null;
  solanaLiquidityUsd: number | null;
  solanaVolume24hUsd: number | null;
  topPoolAddress: string | null;
  decimals: number;
}

export type TimeframeKey = "m5" | "h1" | "h6" | "h24";

export type TimeframeMetrics = Record<TimeframeKey, number | null>;

export interface NewsArticle {
  id: string;
  title: string;
  url: string;
  imageUrl: string | null;
  author: string | null;
  sourceName: string;
  postedAt: string;
  relatedCoinIds: string[];
}

export interface MarketTokenItem {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  decimals: number;
  verified: boolean;
  poolAddress: string;
  poolName: string;
  poolCreatedAt: string | null;
  dexId: string | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  priceChangePct: TimeframeMetrics;
  volumeUsd: TimeframeMetrics;
}

export interface MarketCommodityItem {
  id: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  solanaMint: string;
  issuer: string;
  issuerKey: "ondo" | "xstocks" | "other";
  priceUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  poolCreatedAt: string | null;
  priceChangePct: TimeframeMetrics;
  volumeUsd: TimeframeMetrics;
  decimals: number;
}

export interface WatchlistEntry {
  id: string;
  walletAddress: string;
  mint: string;
  kind: "token" | "stock" | "commodity";
  symbol: string;
  name: string;
  imageUrl: string | null;
  createdAt: string;
  priceUsd: number | null;
  change24hPct: number | null;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
  marketCapUsd: number | null;
  decimals: number;
}

export interface InvoiceRecord {
  id: string;
  creatorWallet: string;
  title: string;
  clientName: string | null;
  fiatCurrency: FiatCurrencyCode;
  fiatAmount: number;
  usdcAmount: number;
  fxRateAtCreation: number;
  status: "PENDING" | "PAID";
  paidTxSignature: string | null;
  paidByWallet: string | null;
  paidTokenMint: string | null;
  paidTokenSymbol: string | null;
  paidTokenAmount: number | null;
  paidFiatValue: number | null;
  createdAt: string;
  paidAt: string | null;
}
