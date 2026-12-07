import { doublePrecision, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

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
