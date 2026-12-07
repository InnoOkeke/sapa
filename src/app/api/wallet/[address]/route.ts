import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { portfolioSnapshots } from "@/db/schema";
import { computeHoldingPnlWithContext } from "@/lib/portfolio-stats";
import { cachedFetch } from "@/lib/server/cache";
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
        pnl: computeHoldingPnlWithContext(
          pnlAndTrades.tokenPnlByMint[b.mint],
          b.uiAmount,
          priceUsd
        ),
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

    const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const tradesLast24h = pnlAndTrades.trades.filter(
      (t) => new Date(t.timestamp).getTime() >= oneDayAgo
    );
    const volume24hUsd = tradesLast24h.reduce((acc, t) => acc + t.volumeUsd, 0);
    const biggest = holdings[0] || null;

    let currentPricedUsd = 0;
    let prevTotalUsd = 0;
    let topMover: (typeof holdings)[number] | null = null;
    for (const h of holdings) {
      if (h.valueUsd !== null && h.valueUsd > 0 && h.change24hPct !== null) {
        const ratio = 1 + h.change24hPct / 100;
        if (ratio > 0.01) {
          currentPricedUsd += h.valueUsd;
          prevTotalUsd += h.valueUsd / ratio;
        }
      }
      if (
        h.valueUsd !== null &&
        h.valueUsd >= 0.01 &&
        h.change24hPct !== null &&
        (!topMover || Math.abs(h.change24hPct) > Math.abs(topMover.change24hPct ?? 0))
      ) {
        topMover = h;
      }
    }
    const change24hUsd = prevTotalUsd > 0 ? currentPricedUsd - prevTotalUsd : 0;
    const change24hPct =
      prevTotalUsd > 0 ? ((currentPricedUsd - prevTotalUsd) / prevTotalUsd) * 100 : null;

    let headline = "Your Solana pocket is ready today";
    let details = "No onchain token balances were found on Solana Mainnet for this wallet yet.";

    if (holdings.length > 0) {
      const biggestShare =
        totalUsd > 0 && biggest?.valueUsd
          ? Math.round((biggest.valueUsd / totalUsd) * 100)
          : 0;

      if (change24hPct !== null && Math.abs(change24hPct) >= 0.05) {
        headline = `Your pocket is ${change24hUsd >= 0 ? "up" : "down"} ${Math.abs(
          change24hPct
        ).toFixed(2)}% in the last 24h`;
      } else if (tradesLast24h.length > 0) {
        headline = `${tradesLast24h.length} DEX ${
          tradesLast24h.length === 1 ? "swap" : "swaps"
        } executed in the last 24h`;
      } else if (stocksUsd > 0) {
        headline = `Holding ${holdings.length} live Solana assets including tokenized stocks today`;
      } else {
        headline = `Holding ${holdings.length} live Solana ${
          holdings.length === 1 ? "asset" : "assets"
        } with zero swaps today`;
      }

      const parts: string[] = [];
      if (biggest) {
        parts.push(
          `${biggest.symbol} is your largest position (${biggestShare}% of your pocket).`
        );
      }
      if (topMover && topMover.change24hPct !== null) {
        parts.push(
          `Top 24h mover: ${topMover.symbol} (${topMover.change24hPct >= 0 ? "+" : ""}${topMover.change24hPct.toFixed(2)}%).`
        );
      }
      if (tradesLast24h.length > 0) {
        parts.push(
          `${tradesLast24h.length} DEX ${
            tradesLast24h.length === 1 ? "swap" : "swaps"
          } totaling $${volume24hUsd.toFixed(2)} recorded over the past 24h.`
        );
      } else if (pnlAndTrades.realizedUsd !== 0 || pnlAndTrades.unrealizedUsd !== 0) {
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
      dailyDigest: {
        headline,
        details,
        tradesLast24h: tradesLast24h.length,
        volume24hUsd,
        change24hUsd,
        change24hPct,
        topMoverSymbol: topMover?.symbol || null,
        topMoverChange24hPct: topMover?.change24hPct ?? null,
        biggestHoldingSymbol: biggest?.symbol || null,
      },
    };

    try {
      await cachedFetch(`snap:${address}`, 3600, async () => {
        const db = getDb();
        await db.insert(portfolioSnapshots).values({
          walletAddress: address,
          totalUsd,
          stocksUsd,
          cryptoUsd,
          stableUsd,
        });
        return true;
      });
    } catch {
      // Never block live wallet summary if snapshot insert fails
    }

    return NextResponse.json(payload);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load Solana Mainnet wallet summary.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
