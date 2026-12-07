import { neon } from "@neondatabase/serverless";

/**
 * Idempotent SAPA schema migrations.
 * Usage: node --env-file=.env scripts/migrate.mjs
 */
const sql = neon(process.env.DATABASE_URL);

const statements = [
  `CREATE TABLE IF NOT EXISTS swaps (
    signature text PRIMARY KEY,
    wallet_address text NOT NULL,
    side text NOT NULL,
    source text NOT NULL,
    input_mint text NOT NULL,
    output_mint text NOT NULL,
    input_symbol text NOT NULL,
    output_symbol text NOT NULL,
    input_amount double precision NOT NULL,
    output_amount double precision NOT NULL,
    input_usd double precision,
    slippage_bps integer NOT NULL DEFAULT 100,
    status text NOT NULL DEFAULT 'CONFIRMED',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_swaps_wallet_created ON swaps (wallet_address, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS client_events (
    id bigserial PRIMARY KEY,
    kind text NOT NULL,
    code text,
    message text NOT NULL,
    wallet_name text,
    wallet_address text,
    path text,
    user_agent text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_client_events_created ON client_events (created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS portfolio_snapshots (
    id bigserial PRIMARY KEY,
    wallet_address text NOT NULL,
    total_usd double precision NOT NULL,
    stocks_usd double precision NOT NULL,
    crypto_usd double precision NOT NULL,
    stable_usd double precision NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_portfolio_snapshots_wallet_created ON portfolio_snapshots (wallet_address, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS shield_scans (
    id bigserial PRIMARY KEY,
    mint text NOT NULL,
    symbol text NOT NULL,
    verdict text NOT NULL,
    risk_score integer NOT NULL,
    liquidity_usd double precision,
    can_sell boolean,
    round_trip_loss_pct double precision,
    scanned_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_shield_scans_mint_scanned ON shield_scans (mint, scanned_at DESC)`,
  `CREATE TABLE IF NOT EXISTS telegram_links (
    wallet_address text PRIMARY KEY,
    chat_id text NOT NULL,
    telegram_username text,
    linked_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS price_alerts (
    id text PRIMARY KEY,
    wallet_address text NOT NULL,
    mint text NOT NULL,
    asset_kind text NOT NULL,
    symbol text NOT NULL,
    name text NOT NULL,
    image_url text,
    direction text NOT NULL,
    target_price_usd double precision NOT NULL,
    fiat_currency text NOT NULL DEFAULT 'USD',
    target_price_fiat double precision,
    telegram_chat_id text,
    status text NOT NULL DEFAULT 'ACTIVE',
    triggered_price_usd double precision,
    last_error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    triggered_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS idx_price_alerts_wallet_created ON price_alerts (wallet_address, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_price_alerts_status ON price_alerts (status, created_at DESC)`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS due_at timestamptz`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS recurrence_interval text NOT NULL DEFAULT 'none'`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS last_reminded_at timestamptz`,
];

for (const statement of statements) {
  await sql.query(statement);
}

const rows = await sql.query(
  "select table_name from information_schema.tables where table_schema='public' order by 1"
);
console.log("Tables:", rows.map((r) => r.table_name).join(", "));
