import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { invoices } from "@/db/schema";
import { CURRENCY_MAP, formatFiat, isSupportedCurrency } from "@/lib/currencies";
import { actionsJson, actionsOptions } from "@/lib/server/blinks";
import {
  buildDirectUsdcPaymentTransaction,
  buildJupiterSwapTransaction,
  ensureMerchantUsdcDestination,
  getJupiterQuote,
} from "@/lib/server/jupiter";
import {
  USDC_DECIMALS,
  USDC_MINT,
  WSOL_MINT,
  isValidSolanaAddress,
} from "@/lib/server/solana";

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
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const origin = getOrigin(req);

  try {
    const db = getDb();
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!inv) {
      return actionsJson({ message: "Invoice not found." }, 404);
    }

    const fiatLabel = isSupportedCurrency(inv.fiatCurrency)
      ? formatFiat(inv.fiatAmount, inv.fiatCurrency)
      : `${inv.fiatAmount} ${inv.fiatCurrency}`;

    if (inv.status === "PAID") {
      return actionsJson({
        type: "action",
        icon: `${origin}/brand/sapa-icon-512.png`,
        title: `Paid: ${inv.title}`,
        description: `This SAPA invoice for ${fiatLabel} (${inv.usdcAmount.toFixed(
          2
        )} USDC) has already been settled on Solana Mainnet.`,
        label: "Already Paid",
        disabled: true,
      });
    }

    if (inv.status === "CANCELLED") {
      return actionsJson({
        type: "action",
        icon: `${origin}/brand/sapa-icon-512.png`,
        title: `Cancelled: ${inv.title}`,
        description: "This SAPA invoice was cancelled by its creator and can no longer be paid.",
        label: "Invoice Cancelled",
        disabled: true,
      });
    }

    const currencyName = isSupportedCurrency(inv.fiatCurrency)
      ? CURRENCY_MAP[inv.fiatCurrency].code
      : inv.fiatCurrency;

    return actionsJson({
      type: "action",
      icon: `${origin}/brand/sapa-icon-512.png`,
      title: `Pay SAPA Invoice: ${inv.title}`,
      description: `Amount due: ${fiatLabel} (${currencyName}) — settles as ${inv.usdcAmount.toFixed(
        2
      )} USDC directly to the freelancer on Solana Mainnet. Powered by CoinGecko rates & Jupiter.`,
      label: `Pay ${inv.usdcAmount.toFixed(2)} USDC`,
      links: {
        actions: [
          {
            type: "transaction",
            label: `Pay ${inv.usdcAmount.toFixed(2)} USDC`,
            href: `/api/actions/pay/${id}?token=usdc`,
          },
          {
            type: "transaction",
            label: `Pay with SOL (~${inv.usdcAmount.toFixed(2)} USDC)`,
            href: `/api/actions/pay/${id}?token=sol`,
          },
        ],
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load Blink.";
    return actionsJson({ message }, 500);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const { searchParams } = new URL(req.url);
  const tokenChoice = (searchParams.get("token") || "usdc").toLowerCase();

  let body: { account?: string };
  try {
    body = (await req.json()) as { account?: string };
  } catch {
    return actionsJson({ message: "Invalid request body." }, 400);
  }

  const payer = (body.account || "").trim();
  if (!isValidSolanaAddress(payer)) {
    return actionsJson({ message: "Valid Solana payer account is required." }, 400);
  }

  try {
    const db = getDb();
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!inv) {
      return actionsJson({ message: "Invoice not found." }, 404);
    }
    if (inv.status === "PAID") {
      return actionsJson({ message: "Invoice has already been paid." }, 409);
    }
    if (inv.status === "CANCELLED") {
      return actionsJson({ message: "This invoice was cancelled by its creator." }, 409);
    }

    const usdcRaw = BigInt(Math.round(inv.usdcAmount * 10 ** USDC_DECIMALS));

    if (tokenChoice === "sol") {
      const destinationAta = await ensureMerchantUsdcDestination(inv.creatorWallet);
      const quote = await getJupiterQuote({
        inputMint: WSOL_MINT,
        outputMint: USDC_MINT,
        amountRaw: usdcRaw.toString(),
        swapMode: "ExactOut",
        slippageBps: 100,
      });
      const built = await buildJupiterSwapTransaction({
        quoteResponse: quote,
        userPublicKey: payer,
        destinationTokenAccount: destinationAta,
      });
      return actionsJson({
        type: "transaction",
        transaction: built.swapTransaction,
        message: `Settling ${inv.usdcAmount.toFixed(2)} USDC to freelancer via Jupiter.`,
      });
    }

    const built = await buildDirectUsdcPaymentTransaction({
      payerWallet: payer,
      merchantWallet: inv.creatorWallet,
      usdcAmountRaw: usdcRaw,
    });

    return actionsJson({
      type: "transaction",
      transaction: built.transactionBase64,
      message: `Paying ${inv.usdcAmount.toFixed(2)} USDC for "${inv.title}".`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to build payment.";
    return actionsJson({ message }, 400);
  }
}

export async function OPTIONS() {
  return actionsOptions();
}
