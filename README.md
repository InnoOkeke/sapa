# SAPA — Plain-English Solana Money for Global Freelancers

**SAPA** is a mobile-first consumer fintech web app and Solana Blinks suite built for the **CoinGecko API × Superteam Long Tail Hackathon (Consumer Apps track)**.

> **One-line pitch:** *Get paid in any Solana token via local-fiat invoices and Blinks, browse live Solana tokens, US stocks & commodities, buy verified RWAs directly, and verify new SPL tokens before swapping.*

---

## Links

- **Repository:** https://github.com/InnoOkeke/sapa
- **Live App (Cloudflare Workers):** https://sapa.inno-okeke.workers.dev
- **Demo Video (<= 3 min):** _Add YouTube / Loom / X link before submission_

---

## What SAPA Combines

Instead of forcing everyday freelancers to juggle five separate crypto dashboards, SAPA unifies four consumer workflows into one Warm-Beige app with zero mock or hardcoded data:

1. **Pocket, Daily Money Note & Live News (`/pocket`)**
   - Connects directly to your **Solana Mainnet-Beta** wallet and displays live SOL, SPL, and Token-2022 balances priced in your local fiat currency (**NGN, USD, EUR, GBP, PHP, CAD, AUD, MYR**).
   - Separates **Stocks & RWAs**, **Cash (Stablecoins)**, and **Crypto**.
   - Generates a plain-English **Daily Money Note** from live 24h portfolio moves, top movers, CoinGecko Wallet PnL, and 24h onchain DEX trades, alongside a live **CoinGecko Market News** feed.

2. **Markets, Asset Details & Charts (`/markets` & `/markets/[mint]`)**
   - **Watchlist (`★`):** Star or unstar any Solana token, tokenized stock, or commodity — persisted per wallet in **Neon Postgres** (`watchlist_items`).
   - **Tokens (`Trending` / `Top Traded`):** Live Solana DEX pools across **24h / 6h / 1h / 5m** timeframes showing price, % change, volume, pool age, and liquidity.
   - **Stocks (`All` / `Equities` / `ETFs`) & Commodities (`All` / `Ondo` / `xStocks`):** CoinGecko-verified tokenized US stocks, ETFs, and gold/silver/oil RWAs on Solana with **direct Buy** (no Shield gate) and automatic **Sell** buttons whenever you hold a balance, routed via **Jupiter Mainnet**.
   - **Premium Asset Details (`/markets/[mint]`):** Scrubbable multi-timeframe OHLCV & line/candle charts (`1H / 24H / 7D / 30D / 90D`), live SAPA analysis signals & CoinGecko 5-pillar GT Score breakdown, asset descriptions & official links, asset-filtered news headlines, direct RWA trading & peg spread, or full **SAPA Shield** guard report + Swap for SPL tokens.
   - **3-Layer Edge Caching:** Uses in-isolate RAM + **Cloudflare KV (`SAPA_CACHE`)** + browser `sessionStorage` SWR + `Cache-Control` headers to keep Market, Chart, and CoinGecko feeds instant without external Redis.

3. **SAPA Swap — Shield-Gated Swaps (`/guard`)**
   - Built for newly listed and long-tail SPL tokens: paste any Solana mint or search pools by name/symbol to run a live **SAPA Shield** audit (**SAFE / CAUTION / AVOID**) across mint authority, freeze authority, top-10 holder concentration, pool liquidity, pool age, and recent DEX buy/sell flow before unlocking **SAPA Swap** (plus a shareable **Check Blink** at `/api/actions/check/[mint]`).

4. **Pay With Any Token Invoices & Solana Blinks (`/pay` & `/pay/[id]`)**
   - Create persistent local-fiat invoices stored in **Neon Postgres**, quoted live to USDC via CoinGecko FX rates.
   - Generates a scannable **QR code**, mobile checkout link (`/pay/[id]`), and shareable **Solana Blink** (`/api/actions/pay/[id]`).
   - Payers connect their wallet, pick **any liquid token they hold**, verify pool depth, and settle **exact USDC directly to the freelancer** via **Jupiter**.

---

## How CoinGecko API Is Used

All CoinGecko requests run strictly server-side (zero API keys exposed to the browser) using the CoinGecko Analyst API:

| Feature | Endpoints Used |
|---|---|
| Multi-fiat FX rates (`NGN, USD, EUR, GBP, PHP, CAD, AUD, MYR`) | `GET /simple/price` |
| Live Market News in Pocket | `GET /news` |
| Live Markets, Watchlist & Asset Details | `GET /onchain/networks/solana/trending_pools`, `pools?sort=h24_volume_usd_desc`, `/coins/{id}`, `/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}`, `/coins/{id}/market_chart` |
| Live wallet & watchlist pricing / metadata | `GET /onchain/simple/networks/solana/token_price/{mints}`, `GET /onchain/networks/solana/tokens/multi/{mints}?include=top_pools` |
| SAPA Shield security, holders, pools & trade flow | `GET /onchain/networks/solana/tokens/{mint}/info`, `/top_holders`, `/pools`, `/pools/{pool}/trades` |
| Token discovery by name/symbol | `GET /onchain/search/pools?network=solana` |
| Live Solana stocks, ETFs & tokenized commodities | `GET /coins/markets?category=tokenized-stock`, `tokenized-exchange-traded-funds-etfs`, `tokenized-commodity-exchange-traded-products-etps`, `tokenized-commodities`, `GET /coins/list?include_platform=true`, `GET /rwas/markets` |
| Daily Money Note 24h moves, PnL & recent DEX trades | `GET /onchain/wallets/{address}/pnl?networks=solana`, `GET /onchain/networks/solana/wallets/{address}/trades` |

Market data powered by [CoinGecko](https://www.coingecko.com).

---

## How Solana Is Used

- **Mainnet-Beta Wallet Adapter:** Connects Phantom and Solflare via `@solana/wallet-adapter-react` (`src/components/providers/SolanaWalletProvider.tsx`).
- **SPL + Token-2022 Reads & Verification:** Reads live SOL, SPL, and Token-2022 balances (including tokenized stocks and commodities) and verifies confirmed settlement signatures onchain (`src/lib/server/solana.ts`).
- **Jupiter Mainnet Swaps & USDC Settlement:** Quotes `ExactIn` and `ExactOut` routes via Jupiter v1 and builds unsigned Mainnet transactions for Markets Buy/Sell, SAPA Swap, and invoice settlement (`src/lib/server/jupiter.ts`).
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

3. **Create the `invoices` and `watchlist_items` tables in Neon Postgres**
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

   CREATE TABLE IF NOT EXISTS watchlist_items (
     id TEXT PRIMARY KEY,
     wallet_address TEXT NOT NULL,
     mint TEXT NOT NULL,
     kind TEXT NOT NULL,
     symbol TEXT NOT NULL,
     name TEXT NOT NULL,
     image_url TEXT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   );
   CREATE INDEX IF NOT EXISTS idx_watchlist_wallet_created ON watchlist_items (wallet_address, created_at DESC);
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

_Add 2–4 screenshots or GIFs of Pocket + News, Markets (Tokens / Stocks / Commodities), SAPA Swap, and Get Paid + Blink before submitting._
