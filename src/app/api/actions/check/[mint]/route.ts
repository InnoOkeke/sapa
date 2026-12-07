import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { actionsJson, actionsOptions } from "@/lib/server/blinks";
import { getTokenSafetyAudit } from "@/lib/server/coingecko";
import { buildJupiterSwapTransaction, getJupiterQuote } from "@/lib/server/jupiter";
import { WSOL_MINT, isValidSolanaAddress } from "@/lib/server/solana";

function getOrigin(req: Request): string {
  const url = new URL(req.url);
  const forwardedHost = req.headers.get("x-forwarded-host");
  const forwardedProto = req.headers.get("x-forwarded-proto") || "https";
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return `${url.protocol}//${url.host}`;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ mint: string }> }
) {
  const { mint } = await context.params;
  const origin = getOrigin(req);

  if (!isValidSolanaAddress(mint)) {
    return actionsJson({ message: "Invalid Solana token mint address." }, 400);
  }

  try {
    const report = await getTokenSafetyAudit(mint);
    const liq =
      report.liquidityUsd !== null
        ? `$${Math.round(report.liquidityUsd).toLocaleString("en-US")}`
        : "No pool";
    const holders =
      report.top10HolderPct !== null ? `${report.top10HolderPct.toFixed(1)}%` : "Unknown";

    return actionsJson({
      type: "action",
      icon: `${origin}/brand/sapa-icon-512.png`,
      title: `SAPA Shield: ${report.symbol} — ${report.verdict}`,
      description: `${report.verdictTitle}. Liquidity: ${liq} | Top 10 hold: ${holders} | Mint auth: ${report.mintAuthority} | Freeze auth: ${report.freezeAuthority}. Data by CoinGecko.`,
      label: `Swap SOL → ${report.symbol}`,
      disabled: report.verdict === "AVOID",
      links: {
        actions: [
          {
            type: "transaction",
            label: `Buy 0.1 SOL of ${report.symbol}`,
            href: `/api/actions/check/${mint}?solAmount=0.1`,
          },
          {
            type: "transaction",
            label: `Buy 0.5 SOL of ${report.symbol}`,
            href: `/api/actions/check/${mint}?solAmount=0.5`,
          },
          {
            type: "transaction",
            label: `Buy ${report.symbol}`,
            href: `/api/actions/check/${mint}?solAmount={amount}`,
            parameters: [
              {
                name: "amount",
                label: "SOL amount (e.g. 0.25)",
                required: true,
              },
            ],
          },
        ],
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to audit token.";
    return actionsJson({ message }, 502);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ mint: string }> }
) {
  const { mint } = await context.params;
  if (!isValidSolanaAddress(mint)) {
    return actionsJson({ message: "Invalid Solana token mint address." }, 400);
  }

  const { searchParams } = new URL(req.url);
  const solAmount = Number(searchParams.get("solAmount") || "0.1");
  if (!Number.isFinite(solAmount) || solAmount <= 0 || solAmount > 100) {
    return actionsJson({ message: "Invalid SOL amount." }, 400);
  }

  let body: { account?: string };
  try {
    body = (await req.json()) as { account?: string };
  } catch {
    return actionsJson({ message: "Invalid JSON body." }, 400);
  }

  const userWallet = (body.account || "").trim();
  if (!isValidSolanaAddress(userWallet)) {
    return actionsJson({ message: "Valid Solana wallet account is required." }, 400);
  }

  try {
    const lamports = Math.round(solAmount * LAMPORTS_PER_SOL);
    const quote = await getJupiterQuote({
      inputMint: WSOL_MINT,
      outputMint: mint,
      amountRaw: String(lamports),
      swapMode: "ExactIn",
      slippageBps: 100,
    });
    const built = await buildJupiterSwapTransaction({
      quoteResponse: quote,
      userPublicKey: userWallet,
    });
    return actionsJson({
      type: "transaction",
      transaction: built.swapTransaction,
      message: `Swapping ${solAmount} SOL via Jupiter after SAPA Shield check.`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to build swap.";
    return actionsJson({ message }, 400);
  }
}

export async function OPTIONS() {
  return actionsOptions();
}
