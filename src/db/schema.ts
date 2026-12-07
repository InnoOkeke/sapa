import {
  bigserial,
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const invoices = pgTable(
  "invoices",
  {
    id: text("id").primaryKey(),
    creatorWallet: text("creator_wallet").notNull(),
    title: text("title").notNull(),
    clientName: text("client_name"),
    fiatCurrency: text("fiat_currency").notNull(),
    fiatAmount: doublePrecision("fiat_amount").notNull(),
    usdcAmount: doublePrecision("usdc_amount").notNull(),
    fxRateAtCreation: doublePrecision("fx_rate_at_creation").notNull(),
    status: text("status").notNull().default("PENDING"),
    paidTxSignature: text("paid_tx_signature"),
    paidByWallet: text("paid_by_wallet"),
    paidTokenMint: text("paid_token_mint"),
    paidTokenSymbol: text("paid_token_symbol"),
    paidTokenAmount: doublePrecision("paid_token_amount"),
    paidFiatValue: doublePrecision("paid_fiat_value"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_invoices_creator_wallet").on(table.creatorWallet, table.createdAt),
  ]
);

export type Invoice = typeof invoices.$inferSelect;
export type NewInvoice = typeof invoices.$inferInsert;

export const watchlistItems = pgTable(
  "watchlist_items",
  {
    id: text("id").primaryKey(),
    walletAddress: text("wallet_address").notNull(),
    mint: text("mint").notNull(),
    kind: text("kind").notNull(),
    symbol: text("symbol").notNull(),
    name: text("name").notNull(),
    imageUrl: text("image_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_watchlist_wallet_created").on(table.walletAddress, table.createdAt),
  ]
);

export type WatchlistItem = typeof watchlistItems.$inferSelect;
export type NewWatchlistItem = typeof watchlistItems.$inferInsert;

export const swaps = pgTable(
  "swaps",
  {
    signature: text("signature").primaryKey(),
    walletAddress: text("wallet_address").notNull(),
    side: text("side").notNull(),
    source: text("source").notNull(),
    inputMint: text("input_mint").notNull(),
    outputMint: text("output_mint").notNull(),
    inputSymbol: text("input_symbol").notNull(),
    outputSymbol: text("output_symbol").notNull(),
    inputAmount: doublePrecision("input_amount").notNull(),
    outputAmount: doublePrecision("output_amount").notNull(),
    inputUsd: doublePrecision("input_usd"),
    slippageBps: integer("slippage_bps").notNull().default(100),
    status: text("status").notNull().default("CONFIRMED"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_swaps_wallet_created").on(table.walletAddress, table.createdAt)]
);

export type SwapRecord = typeof swaps.$inferSelect;
export type NewSwapRecord = typeof swaps.$inferInsert;

export const clientEvents = pgTable(
  "client_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    kind: text("kind").notNull(),
    code: text("code"),
    message: text("message").notNull(),
    walletName: text("wallet_name"),
    walletAddress: text("wallet_address"),
    path: text("path"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_client_events_created").on(table.createdAt)]
);

export type NewClientEvent = typeof clientEvents.$inferInsert;

export const portfolioSnapshots = pgTable(
  "portfolio_snapshots",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    walletAddress: text("wallet_address").notNull(),
    totalUsd: doublePrecision("total_usd").notNull(),
    stocksUsd: doublePrecision("stocks_usd").notNull(),
    cryptoUsd: doublePrecision("crypto_usd").notNull(),
    stableUsd: doublePrecision("stable_usd").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_portfolio_snapshots_wallet_created").on(table.walletAddress, table.createdAt),
  ]
);

export type PortfolioSnapshotRecord = typeof portfolioSnapshots.$inferSelect;
export type NewPortfolioSnapshot = typeof portfolioSnapshots.$inferInsert;

export const shieldScans = pgTable(
  "shield_scans",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    mint: text("mint").notNull(),
    symbol: text("symbol").notNull(),
    verdict: text("verdict").notNull(),
    riskScore: integer("risk_score").notNull(),
    liquidityUsd: doublePrecision("liquidity_usd"),
    canSell: boolean("can_sell"),
    roundTripLossPct: doublePrecision("round_trip_loss_pct"),
    scannedAt: timestamp("scanned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_shield_scans_mint_scanned").on(table.mint, table.scannedAt)]
);

export type ShieldScanRecord = typeof shieldScans.$inferSelect;
export type NewShieldScan = typeof shieldScans.$inferInsert;
