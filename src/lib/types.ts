import type { AssetSocialProfile } from "@/lib/asset-social";
import type { FiatCurrencyCode } from "@/lib/currencies";
import type { HoldingPnl } from "@/lib/portfolio-stats";
import type { RwaProfile } from "@/lib/rwa-enrichment";
import type { WalletHygieneSummary } from "@/lib/wallet-hygiene";

export type {
  CloseableTokenAccount,
  TokenApprovalItem,
  TokenProgramKind,
  WalletHygieneSummary,
} from "@/lib/wallet-hygiene";

export type {
  AlertDirection,
  AlertStatus,
  PriceAlertItem,
  TelegramLinkSummary,
} from "@/lib/alerts";
export type { AssetSocialProfile } from "@/lib/asset-social";
export type {
  MarketMoverItem,
  MarketMoversResponse,
  MoverDuration,
} from "@/lib/market-movers";
export type {
  HolderChartPoint,
  HolderGrowthSummary,
  SmartMoneySummary,
  TokenOnchainIntelResponse,
  TopTraderRow,
  WhaleTradeRow,
  WhaleTradesSummary,
} from "@/lib/onchain-intel";
export type {
  HoldingPnl,
  PortfolioHistoryPoint,
  PortfolioHistoryRange,
  PortfolioHistoryResponse,
} from "@/lib/portfolio-stats";
export type { RwaProfile } from "@/lib/rwa-enrichment";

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
  pnl?: HoldingPnl | null;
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

export interface SwapReceiptItem {
  signature: string;
  walletAddress: string;
  side: "buy" | "sell" | "swap";
  source: "markets" | "shield" | "pay";
  inputMint: string;
  outputMint: string;
  inputSymbol: string;
  outputSymbol: string;
  inputAmount: number;
  outputAmount: number;
  inputUsd: number | null;
  slippageBps: number;
  status: "PENDING" | "CONFIRMED" | "FAILED";
  createdAt: string;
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
  dailyDigest: {
    headline: string;
    details: string;
    tradesLast24h: number;
    volume24hUsd: number;
    change24hUsd: number;
    change24hPct: number | null;
    topMoverSymbol: string | null;
    topMoverChange24hPct: number | null;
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
  whyItMatters?: string;
}

export interface ShieldSellSimulation {
  tested: boolean;
  canSell: boolean | null;
  roundTripLossPct: number | null;
  status: "good" | "warn" | "bad" | "unknown";
  summary: string;
}

export interface ShieldHistorySummary {
  previousVerdict: ShieldVerdict | null;
  previousRiskScore: number | null;
  previousScannedAt: string | null;
  trend: "worsened" | "improved" | "unchanged" | "first_scan";
  scanCount: number;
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
  riskScore: number;
  sellSimulation: ShieldSellSimulation;
  history?: ShieldHistorySummary;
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

export interface WalletShieldScanItem {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  uiAmount: number;
  valueUsd: number | null;
  riskScore: number;
  verdict: ShieldVerdict;
  verdictTitle: string;
  canSell: boolean | null;
  roundTripLossPct: number | null;
  liquidityUsd: number | null;
  history?: ShieldHistorySummary;
}

export interface WalletShieldScanResponse {
  walletAddress: string;
  scannedAt: string;
  scannedCount: number;
  skippedBaseAssetsCount: number;
  avoidCount: number;
  cautionCount: number;
  safeCount: number;
  worsenedCount: number;
  overallStatus: ShieldVerdict;
  items: WalletShieldScanItem[];
  hygiene?: WalletHygieneSummary | null;
  hygieneError?: string | null;
  hygieneCandidateMints?: string[];
  hygieneMetadataByMint?: Record<
    string,
    { symbol?: string | null; name?: string | null; imageUrl?: string | null }
  >;
}

export type TimeframeKey = "m5" | "h1" | "h6" | "h24";

export type TimeframeMetrics = Record<TimeframeKey, number | null>;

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
  priceChangePct: TimeframeMetrics;
  marketCapUsd: number | null;
  solanaLiquidityUsd: number | null;
  solanaVolume24hUsd: number | null;
  topPoolAddress: string | null;
  decimals: number;
}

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
  status: "PENDING" | "PAID" | "CANCELLED";
  paidTxSignature: string | null;
  paidByWallet: string | null;
  paidTokenMint: string | null;
  paidTokenSymbol: string | null;
  paidTokenAmount: number | null;
  paidFiatValue: number | null;
  dueAt?: string | null;
  recurrenceInterval?: "none" | "weekly" | "biweekly" | "monthly" | null;
  lastRemindedAt?: string | null;
  createdAt: string;
  paidAt: string | null;
}

export type AssetKind = "token" | "stock" | "commodity";

export type ChartRangeKey = "1h" | "24h" | "7d" | "30d" | "90d";

export interface ChartCandlePoint {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface AssetChartResponse {
  mint: string;
  range: ChartRangeKey;
  source: "pool_ohlcv" | "coin_market_chart";
  points: ChartCandlePoint[];
  changePct: number | null;
  startPriceUsd: number | null;
  endPriceUsd: number | null;
  updatedAt: string;
}

export interface AnalysisSignal {
  label: string;
  status: "good" | "warn" | "bad" | "neutral";
  detail: string;
}

export interface AssetDetailResponse {
  mint: string;
  kind: AssetKind;
  assetClass?: "equity" | "etf";
  symbol: string;
  name: string;
  imageUrl: string | null;
  bannerImageUrl: string | null;
  decimals: number;
  coingeckoCoinId: string | null;
  verified: boolean;
  issuer: string | null;
  categories: string[];
  description: string | null;
  links: {
    website: string | null;
    twitter: string | null;
    telegram: string | null;
    discord: string | null;
    solscan: string;
    coingecko: string | null;
  };
  priceUsd: number | null;
  referenceSymbol: string | null;
  referencePriceUsd: number | null;
  spreadPct: number | null;
  priceChangePct: {
    m5: number | null;
    h1: number | null;
    h6: number | null;
    h24: number | null;
    d7: number | null;
    d30: number | null;
  };
  high24hUsd: number | null;
  low24hUsd: number | null;
  athUsd: number | null;
  athChangePct: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  poolAddress: string | null;
  poolName: string | null;
  poolCreatedAt: string | null;
  gtScore: number | null;
  gtScoreDetails: {
    pool: number | null;
    transaction: number | null;
    creation: number | null;
    info: number | null;
    holders: number | null;
  } | null;
  holdersCount: number | null;
  top10HolderPct: number | null;
  developerHoldingPct: number | null;
  shield: TokenShieldReport | null;
  analysisHeadline: string;
  analysisSignals: AnalysisSignal[];
  rwaProfile?: RwaProfile | null;
  social?: AssetSocialProfile | null;
  assetNews: NewsArticle[];
  marketPulseNews: NewsArticle[];
  updatedAt: string;
}
