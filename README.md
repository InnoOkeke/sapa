# SAPA — Plain-English Solana Money for Global Freelancers

**SAPA** is a mobile-first consumer fintech web app and Solana Blinks suite built for the **CoinGecko API × Superteam Long Tail Hackathon (Consumer Apps track)**.

> **One-line pitch:** *Get paid in any Solana token via local-fiat invoices and Blinks, verify tokens in plain English before swapping, park earnings in live Solana tokenized stocks, and export timestamped tax receipts.*

---

## Links

- **Repository:** https://github.com/InnoOkeke/sapa
- **Live App (Cloudflare Workers):** https://sapa.inno-okeke.workers.dev
- **Demo Video (<= 3 min):** _Add YouTube / Loom / X link before submission_

---

## What SAPA Combines

Instead of forcing everyday freelancers to juggle five separate crypto dashboards, SAPA unifies four consumer workflows into one Warm-Beige app with zero mock or hardcoded data:

1. **Pocket & Weekly Money Note (`/pocket`)**
   - Displays real **Solana Mainnet-Beta** SOL, SPL, and Token-2022 balances priced in your local fiat currency (**NGN, USD, EUR, GBP, PHP, CAD, AUD, MYR**).
   - Automatically separates **Tokenized Stocks & RWAs**, **Cash (Stablecoins)**, and **Crypto**.
   - Generates a plain-English **Weekly Money Note** from live CoinGecko Wallet PnL and recent onchain DEX trades (plus read-only wallet inspection for any Solana address).

2. **Pay With Any Token Invoices & Solana Blinks (`/pay` & `/pay/[id]`)**
   - Create persistent local-fiat invoices stored in **Neon Postgres**, quoted live to USDC via CoinGecko FX rates.
   - Generates a scannable **QR code**, mobile checkout link (`/pay/[id]`), and shareable **Solana Blink** (`/api/actions/pay/[id]`).
   - Clients connect their wallet, pick **any liquid token they hold**, verify Solana DEX pool liquidity, and settle **exact USDC directly to the freelancer** via **Jupiter**.

3. **SAPA Swap (Shield-Gated Swaps) & Live Solana Tokenized Stocks (`/guard`)**
   - **Shield-First SAPA Swap:** Every swap is gated behind a live **SAPA Shield** check. Paste any Solana mint (or search by ticker) for a plain-English **SAFE / CAUTION / AVOID** verdict covering mint authority, freeze authority, top-10 holder concentration, pool liquidity, pool age, and recent DEX buy/sell pressure before unlocking **SAPA Swap** (routed via Jupiter Mainnet), plus a shareable **Check Blink** (`/api/actions/check/[mint]`).
   - **Live Solana Tokenized Stocks (RWAs):** Dynamically fetches real tokenized equities deployed on Solana Mainnet, comparing each token's **live onchain DEX price** against its **real-world reference price** and pool depth, with 1-tap **Shield Check & SAPA Swap**.

4. **Timestamped Receipts & Tax (`/tax`)**
   - Merges settled SAPA invoices from Neon Postgres with live CoinGecko Solana DEX trades into a local-fiat ledger with **Export CSV** and **Print / Save PDF** support.

---

## How CoinGecko API Is Used

All CoinGecko requests run strictly server-side (zero API keys exposed to the browser) using the CoinGecko Analyst API:

| Feature | Endpoints Used |
|---|---|
| Multi-fiat FX rates (`NGN, USD, EUR, GBP, PHP, CAD, AUD, MYR`) | `GET /simple/price` |
| Live wallet token pricing & 24h changes | `GET /onchain/simple/networks/solana/token_price/{mints}` |
| Token metadata, decimals & top pool liquidity | `GET /onchain/networks/solana/tokens/multi/{mints}?include=top_pools` |
| SAPA Shield security, holders, pools & trade flow | `GET /onchain/networks/solana/tokens/{mint}/info`, `/top_holders`, `/pools`, `/pools/{pool}/trades` |
| Token discovery by name/symbol | `GET /onchain/search/pools?network=solana` |
| Live Solana tokenized stocks & reference spreads | `GET /coins/markets?category=tokenized-stock`, `GET /coins/list?include_platform=true`, `GET /rwas/markets` |
| Weekly digest & tax ledger PnL/trades | `GET /onchain/wallets/{address}/pnl?networks=solana`, `GET /onchain/networks/solana/wallets/{address}/trades` |

Market data powered by [CoinGecko](https://www.coingecko.com).

---

## How Solana Is Used

- **Mainnet-Beta Wallet Adapter:** Connects Phantom and Solflare via `@solana/wallet-adapter-react` (`src/components/providers/SolanaWalletProvider.tsx`).
- **SPL + Token-2022 Reads & Verification:** Reads live SOL, SPL, and Token-2022 balances (including tokenized stocks) and verifies confirmed settlement signatures onchain (`src/lib/server/solana.ts`).
- **Jupiter Mainnet Swaps & USDC Settlement:** Quotes `ExactIn` and `ExactOut` routes via Jupiter v1 and builds unsigned Mainnet transactions settling USDC directly to the freelancer's USDC ATA (`src/lib/server/jupiter.ts`).
- **Solana Actions / Blinks (v2.2):** Exposes `/actions.json`, `/api/actions/pay/[id]`, and `/api/actions/check/[mint]` with CORS and Solana Actions headers.

---

## Local Setup

1. **Install dependencies**
   ```bash
   pnpm install
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env` and fill in your values (never commit `.env`):
   ```bash
   cp .env.example .env
   ```
   Required variables:
   - `COINGECKO_API_KEY` — CoinGecko Pro / Analyst API key (server-only)
   - `COINGECKO_API_BASE_URL` — `https://pro-api.coingecko.com/api/v3`
   - `SOLANA_RPC_URL` & `NEXT_PUBLIC_SOLANA_RPC_URL` — Solana Mainnet RPC URL
   - `DATABASE_URL` — Neon Postgres connection string
   - `NEXT_PUBLIC_APP_URL` — Public app URL (e.g. `http://localhost:3000` locally or your Workers URL in prod)

3. **Create the `invoices` table in Neon Postgres**
   ```sql
   CREATE TABLE IF NOT EXISTS invoices (
     id TEXT PRIMARY KEY,
     creator_wallet TEXT NOT NULL,
     title TEXT NOT NULL,
     client_name TEXT,
     fiat_currency TEXT NOT NULL,
     fiat_amount DOUBLE PRECISION NOT NULL,
     usdc_amount DOUBLE PRECISION NOT NULL,
     fx_rate_at_creation DOUBLE PRECISION NOT NULL,
     status TEXT NOT NULL DEFAULT 'PENDING',
     paid_tx_signature TEXT,
     paid_by_wallet TEXT,
     paid_token_mint TEXT,
     paid_token_symbol TEXT,
     paid_token_amount DOUBLE PRECISION,
     paid_fiat_value DOUBLE PRECISION,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     paid_at TIMESTAMPTZ
   );
   CREATE INDEX IF NOT EXISTS idx_invoices_creator_wallet ON invoices (creator_wallet, created_at DESC);
   ```

4. **Run locally**
   ```bash
   pnpm run dev
   ```

5. **Build & Deploy to Cloudflare Workers**
   ```bash
   pnpm exec wrangler login
   pnpm run cf:build
   pnpm run cf:deploy
   ```
   Set `COINGECKO_API_KEY`, `COINGECKO_API_BASE_URL`, `SOLANA_RPC_URL`, and `DATABASE_URL` as Worker secrets via `wrangler secret put <NAME>`.

---

## Screenshots

_Add 2–4 screenshots or GIFs of Pocket, Get Paid + Blink, SAPA Shield / Live Stocks, and Receipts & Tax before submitting._
