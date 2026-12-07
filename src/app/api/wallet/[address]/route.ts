import { NextResponse } from "next/server";
import {
  getLiveSolanaCommodities,
  getLiveSolanaTokenizedStocks,
  getMultiFiatRates,
  getOnchainTokenPrices,
  getTokensMultiMetadata,
  getWalletPnlAndTrades,
} from "@/lib/server/coingecko";
import { USDC_MINT, WSOL_MINT, getWalletBalances, isValidSolanaAddress } from "@/lib/server/solana";
import type { WalletHolding, WalletSummaryResponse } from "@/lib/types";

const KNOWN_STABLE_MINTS = new Set<string>([
  USDC_MINT,
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
]);

export async function GET(
  _req: Request,
  context: { params: Promise<{ address: string }> }
) {
  const { address } = await context.params;
  if (!isValidSolanaAddress(address)) {
    return NextResponse.json({ error: "Invalid Solana wallet address." }, { status: 400 });
  }

  try {
    const [rawBalances, rates, pnlAndTrades, tokenizedStocks, tokenizedCommodities] =
      await Promise.all([
        getWalletBalances(address),
        getMultiFiatRates(),
        getWalletPnlAndTrades(address),
        getLiveSolanaTokenizedStocks().catch(() => []),
        getLiveSolanaCommodities().catch(() => []),
      ]);

    const stockMintSet = new Set([
      ...tokenizedStocks.map((s) => s.solanaMint),
      ...tokenizedCommodities.map((c) => c.solanaMint),
    ]);
    const mints = rawBalances.map((b) => b.mint);

    const [pricesMap, metaMap] = await Promise.all([
      getOnchainTokenPrices(mints),
      getTokensMultiMetadata(mints),
    ]);

    const holdings: WalletHolding[] = rawBalances.map((b) => {
      const meta = metaMap[b.mint];
      const priceInfo = pricesMap[b.mint];
      const fallbackSolUsd = b.mint === WSOL_MINT ? rates.solUsd : null;
      const fallbackUsdcUsd = b.mint === USDC_MINT ? rates.usdcUsd : null;
      const priceUsd = priceInfo?.priceUsd ?? meta?.priceUsd ?? fallbackSolUsd ?? fallbackUsdcUsd ?? null;
      const valueUsd = priceUsd !== null ? b.uiAmount * priceUsd : null;

      let category: WalletHolding["category"] = "crypto";
      if (stockMintSet.has(b.mint)) {
        category = "stock";
      } else if (KNOWN_STABLE_MINTS.has(b.mint)) {
        category = "stable";
      }

      const defaultSymbol = b.mint === WSOL_MINT ? "SOL" : b.mint.slice(0, 4).toUpperCase();
      const defaultName = b.mint === WSOL_MINT ? "Solana" : `Token ${b.mint.slice(0, 6)}`;

      return {
        mint: b.mint,
        symbol: b.mint === WSOL_MINT ? "SOL" : meta?.symbol || defaultSymbol,
        name: b.mint === WSOL_MINT ? "Solana" : meta?.name || defaultName,
        imageUrl: meta?.imageUrl || null,
        decimals: b.mint === WSOL_MINT ? 9 : meta?.decimals ?? b.decimals,
        uiAmount: b.uiAmount,
        rawAmount: b.rawAmount,
        priceUsd,
        valueUsd,
        change24hPct:
          b.mint === WSOL_MINT
            ? rates.sol24hChangePct
            : priceInfo?.change24hPct ?? null,
        liquidityUsd: meta?.totalReserveUsd ?? meta?.topPoolReserveUsd ?? null,
        category,
        isToken2022: b.isToken2022,
      };
    });

    holdings.sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));

    let totalUsd = 0;
    let stocksUsd = 0;
    let cryptoUsd = 0;
    let stableUsd = 0;

    for (const h of holdings) {
      const v = h.valueUsd ?? 0;
      totalUsd += v;
      if (h.category === "stock") stocksUsd += v;
      else if (h.category === "stable") stableUsd += v;
      else cryptoUsd += v;
    }

    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const tradesLast7d = pnlAndTrades.trades.filter(
      (t) => new Date(t.timestamp).getTime() >= sevenDaysAgo
    );
    const volume7dUsd = tradesLast7d.reduce((acc, t) => acc + t.volumeUsd, 0);
    const biggest = holdings[0] || null;

    let headline = "Your Solana pocket is ready";
    let details = "No onchain token balances were found on Solana Mainnet for this wallet yet.";

    if (holdings.length > 0) {
      const biggestShare =
        totalUsd > 0 && biggest?.valueUsd
          ? Math.round((biggest.valueUsd / totalUsd) * 100)
          : 0;
      if (tradesLast7d.length > 0) {
        headline = `${tradesLast7d.length} DEX ${
          tradesLast7d.length === 1 ? "trade" : "trades"
        } recorded in the last 7 days`;
      } else if (stocksUsd > 0) {
        headline = `Holding ${holdings.length} live Solana assets including tokenized stocks`;
      } else {
        headline = `Holding ${holdings.length} live Solana ${
          holdings.length === 1 ? "asset" : "assets"
        } with zero swaps this week`;
      }

      const parts: string[] = [];
      if (biggest) {
        parts.push(
          `${biggest.symbol} is your largest position (${biggestShare}% of your pocket).`
        );
      }
      if (pnlAndTrades.realizedUsd !== 0 || pnlAndTrades.unrealizedUsd !== 0) {
        parts.push(
          `CoinGecko tracks $${Math.abs(pnlAndTrades.unrealizedUsd).toFixed(2)} ${
            pnlAndTrades.unrealizedUsd >= 0 ? "unrealized gain" : "unrealized loss"
          } and $${Math.abs(pnlAndTrades.realizedUsd).toFixed(2)} ${
            pnlAndTrades.realizedUsd >= 0 ? "realized gain" : "realized loss"
          }.`
        );
      } else {
        parts.push(
          "No realized or unrealized DEX PnL events were reported by CoinGecko for this wallet yet."
        );
      }
      details = parts.join(" ");
    }

    const payload: WalletSummaryResponse = {
      walletAddress: address,
      updatedAt: new Date().toISOString(),
      totalUsd,
      stocksUsd,
      cryptoUsd,
      stableUsd,
      holdings,
      pnl: {
        realizedUsd: pnlAndTrades.realizedUsd,
        unrealizedUsd: pnlAndTrades.unrealizedUsd,
        totalTokensTracked: pnlAndTrades.totalTokensTracked,
      },
      recentTrades: pnlAndTrades.trades.slice(0, 20),
      weeklyDigest: {
        headline,
        details,
        tradesLast7d: tradesLast7d.length,
        volume7dUsd,
        biggestHoldingSymbol: biggest?.symbol || null,
      },
    };

    return NextResponse.json(payload);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load Solana Mainnet wallet summary.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
