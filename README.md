# SAPA — Plain-English Solana Money for Global Freelancers

**SAPA** is a mobile-first consumer fintech web app, installable PWA, and Solana Blinks suite built for the **CoinGecko API × Superteam Long Tail Hackathon (Consumer Apps track)**.

> **One-line pitch:** *Get paid in any Solana token via local-fiat invoices and Blinks, screen Safe Gems and Market Movers, buy verified US stocks & commodities directly, inspect 30D holder growth, smart-money traders, whale moves & community sentiment, and verify new SPL tokens before swapping.*

---

## Links

- **Live App (Cloudflare Workers):** https://sapa.inno-okeke.workers.dev
- **Repository:** https://github.com/InnoOkeke/sapa
- **Telegram Price Alerts Bot:** [@SapaAlertBot](https://t.me/SapaAlertBot)
- **Demo Video (<= 3 min):** _Add YouTube / Loom / X link before submission_

---

## What SAPA Combines

Instead of forcing everyday freelancers to juggle five separate crypto dashboards, SAPA unifies five consumer workflows into one Warm-Beige mobile-first app with zero mock or hardcoded data:

1. **Pocket, Portfolio History, Daily Money Note & Clean English News (`/pocket`)**
   - Connects directly to **Solana Mainnet-Beta** via a custom Warm-Beige **Wallet Picker** (Phantom, Solflare, and Mobile Wallet Adapter) and displays live SOL, SPL, and Token-2022 balances priced in your local fiat currency (**NGN, USD, EUR, GBP, PHP, CAD, AUD, MYR**).
   - Separates **Stocks & RWAs**, **Cash (Stablecoins)**, and **Crypto**, with per-token unrealized PnL and cost basis.
   - Plots interactive **24H / 7D / 30D Portfolio History** backed by Neon snapshots (`portfolio_snapshots`).
   - Generates a shareable **Daily Money Note** (with **Privacy Mode** balance masking) from live 24h portfolio moves, CoinGecko Wallet PnL, and onchain DEX trades.
   - Displays **Swap Receipts** with live onchain signature status polling (`PENDING` → `CONFIRMED`) and a clean English-only **CoinGecko Market News** feed (server-filtered to exclude Tree News and non-English wires).

2. **Markets, Safe Gems, Market Movers & Asset Details (`/markets` & `/markets/[mint]`)**
   - **Watchlist + Price Alerts (`★`):** Star or unstar any Solana token, tokenized stock, or commodity (persisted per wallet in Neon Postgres `watchlist_items`) and manage Telegram target-price alerts directly alongside your Watchlist or from the global top-bar **Alerts Bell**.
   - **Tokens:** Switch between **Trending**, **Top Traded**, **New Pools**, **Safe Gems** (CoinGecko Megafilter server screening: GT Score ≥ 75, Liquidity ≥ $50K, 24h Volume ≥ $25K), and **Movers** (`1H / 24H / 7D` market-wide Solana Top Gainers & Losers), plus global CoinGecko Solana search.
   - **Stocks (`All` / `Equities` / `ETFs`) & Commodities (`All` / `Ondo` / `xStocks`):** CoinGecko-verified tokenized US stocks, ETFs, and gold/silver/oil RWAs on Solana with **US Market Hours** status, a **Stock-vs-Token Peg Comparison** table, and direct **Buy / Sell** routed via **Jupiter Mainnet** with zero Shield gate.
   - **Rich Asset Details (`/markets/[mint]`):**
     - **Charts:** Interactive `1H / 24H / 7D / 30D / 90D` line/candlestick charts powered by DEX OHLCV and CoinGecko market charts.
     - **Overview:** Price stats, Real-World Peg check, issuer/description, and **Global RWA Footprint** (`GET /rwas/{id}?tokenized_market_data=true`) showing global tokenized market cap, 24h volume, and 1H–1Y performance for stocks & commodities.
     - **Analysis:** Plain-English SAPA signals, 5-pillar CoinGecko GT Score breakdown, **30D Holder Growth Timeline**, **Smart Money Top Traders** (realized + unrealized PnL), and **Live Whale Moves** tape in local fiat (`$1K+` swaps with Buy vs. Sell pressure bar).
     - **Social:** Replaces News on Solana tokens (and sits beside **News** on Stocks & Commodities) with CoinGecko **Community Sentiment** (Bullish % vs. Bearish %), **CoinGecko Watchlist Reach**, `gt_verified` metadata badge, official X/Telegram/Discord/Reddit/Farcaster/Zora channels, live `$SYMBOL` X search, whitepapers, GitHub repos, and explorers.

3. **SAPA Shield & Wallet Health Scanner (`/guard`)**
   - Built for newly listed and long-tail SPL tokens: paste any Solana mint or search pools by name/symbol to run a deterministic **0–100 Risk Score** (`SAFE / CAUTION / AVOID`) across mint authority, freeze authority, top-10 holder concentration, pool liquidity, pool age, recent DEX buy/sell flow, and **live Jupiter round-trip sellability simulation** (honeypot & hidden-tax detection).
   - Tracks scan-over-scan changes (`shield_scans` history), scans your entire connected wallet in one tap for risky/illiquid dust, unlocks **SAPA Swap** with safety gating, and exposes a shareable **Check Blink** (`/api/actions/check/[mint]`).

4. **Pay With Any Token Invoices & Solana Blinks (`/pay` & `/pay/[id]`)**
   - Create persistent local-fiat invoices in **Neon Postgres** (`invoices`) with **due dates**, **overdue badges**, one-tap **reminders**, **recurring templates** (`weekly`, `biweekly`, `monthly`), and **CSV / Print-to-PDF** export.
   - Generates a scannable **QR code**, mobile checkout link (`/pay/[id]`), and shareable **Solana Blink** (`/api/actions/pay/[id]`).
   - Payers connect any wallet, pay with **any liquid token they hold**, and settle **exact USDC directly to the freelancer** via **Jupiter**.

5. **Automated Telegram Price Alerts (`@SapaAlertBot` + Cloudflare Cron)**
   - Set **Above / Below** USD or local-fiat target price alerts on any token, stock, or commodity and link Telegram via `@SapaAlertBot` (`/start`, `/alerts`, `/unlink`).
   - Checked automatically every 5 minutes by Cloudflare Workers Cron (`*/5 * * * *` via `custom-worker.mjs` → `/api/cron/alerts`) against live CoinGecko prices.

---

## How CoinGecko API Is Used

All CoinGecko requests run strictly server-side (zero API keys exposed to the browser) using the CoinGecko Analyst API:

| Feature | CoinGecko Endpoints Used |
|---|---|
| Multi-fiat FX rates (`NGN, USD, EUR, GBP, PHP, CAD, AUD, MYR`) | `GET /simple/price` |
| Live English Market & RWA News | `GET /news` (filtered server-side for English-only, excluding Tree News) |
| Solana Tokens, New Pools & Safe Gems Screener | `GET /onchain/networks/solana/trending_pools`, `/pools`, `/new_pools`, `GET /onchain/pools/megafilter` |
| Solana Market-Wide Gainers & Losers (`1H / 24H / 7D`) | `GET /coins/top_gainers_losers`, `GET /coins/list?include_platform=true` |
| Live Wallet, Watchlist & Price Alert Quotes | `GET /onchain/simple/networks/solana/token_price/{mints}`, `GET /onchain/networks/solana/tokens/multi/{mints}?include=top_pools` |
| Charts & Pool OHLCV | `GET /onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}`, `GET /coins/{id}/market_chart` |
| Shield Security, Holders, Smart Money & Whale Trades | `GET /onchain/networks/solana/tokens/{mint}/info`, `/top_holders`, `/holders_chart`, `/top_traders`, `/trades`, `/pools`, `/pools/{pool}/trades` |
| Social Sentiment, Watchlist Reach & Official Links | `GET /coins/{id}?community_data=true`, `GET /onchain/networks/solana/tokens/{mint}/info` |
| Token Discovery Search | `GET /onchain/search/pools?network=solana` |
| Live Solana Stocks, ETFs & Enriched Commodities/RWAs | `GET /coins/markets?category=tokenized-stock`, `tokenized-exchange-traded-funds-etfs`, `tokenized-commodities`, `GET /rwas/list`, `GET /rwas/{id}?tokenized_market_data=true`, `GET /rwas/markets` |
| Daily Money Note PnL & Recent DEX Trades | `GET /onchain/wallets/{address}/pnl?networks=solana`, `GET /onchain/networks/solana/wallets/{address}/trades` |

Market data powered by [CoinGecko](https://www.coingecko.com).

---

## How Solana, Caching & PWA Are Used

- **Mainnet-Beta Wallet Adapter + Custom Picker:** Connects Phantom, Solflare, and Mobile Wallet Adapter via `@solana/wallet-adapter-react` (`src/components/providers/SolanaWalletProvider.tsx`, `src/components/wallet/WalletPickerModal.tsx`).
- **SPL + Token-2022 Reads & Settlement Verification:** Reads live SOL, SPL, and Token-2022 balances (including tokenized stocks and commodities) and verifies confirmed settlement signatures onchain (`src/lib/server/solana.ts`).
- **Jupiter Mainnet Swaps & Round-Trip Sell Simulation:** Quotes `ExactIn` and `ExactOut` routes via Jupiter v1 (`src/lib/server/jupiter.ts`) for Markets Buy/Sell, SAPA Swap, Shield sellability checks, and invoice USDC settlement.
- **Solana Actions / Blinks (v2.2):** Exposes `/actions.json`, `/api/actions/pay/[id]`, and `/api/actions/check/[mint]` with CORS and Solana Actions headers.
- **3-Layer Edge Caching:** Combines in-isolate memory + **Cloudflare KV (`SAPA_CACHE`)** + browser `sessionStorage` SWR + HTTP `Cache-Control` headers.
- **Installable PWA:** Includes Web App Manifest (`src/app/manifest.ts`), Service Worker (`public/sw.js`), and install prompt (`src/components/layout/PwaInstallBanner.tsx`).

---

## Local Setup & Commands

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

   Optional (for Telegram alerts & Cron):
   - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `CRON_SECRET`

3. **Run Neon Postgres migrations**
   Run the Drizzle schema migration and idempotent setup script (`invoices`, `watchlist_items`, `swaps`, `client_events`, `portfolio_snapshots`, `shield_scans`, `telegram_links`, `price_alerts`):
   ```bash
   pnpm exec drizzle-kit push
   node --env-file=.env scripts/migrate.mjs
   ```

4. **Run locally & verify**
   ```bash
   pnpm run dev
   ```
   Verify lint, TypeScript types, and the 45 unit tests (`tests/*.test.ts`):
   ```bash
   pnpm run lint
   pnpm exec tsc --noEmit
   pnpm test
   ```

5. **Build & Deploy to Cloudflare Workers (with `custom-worker.mjs` Cron)**
   ```bash
   npx wrangler login
   pnpm run cf:build
   npx wrangler deploy
   ```
   Set runtime secrets via `npx wrangler secret put <NAME>`:
   `COINGECKO_API_KEY`, `COINGECKO_API_BASE_URL`, `SOLANA_RPC_URL`, `DATABASE_URL`, plus optional `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `CRON_SECRET`.

---

## Screenshots

_Add 2–4 screenshots or GIFs of Pocket + Daily Money Note, Markets (Safe Gems / Movers / Stocks), Asset Details (Whale Moves / Social / RWA), SAPA Shield, and Get Paid + Blink before submitting._
