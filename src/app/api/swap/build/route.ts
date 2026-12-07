import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildDirectUsdcPaymentTransaction,
  buildJupiterSwapTransaction,
  ensureMerchantUsdcDestination,
  type JupiterQuoteResponse,
} from "@/lib/server/jupiter";
import { isValidSolanaAddress } from "@/lib/server/solana";

const DirectUsdcSchema = z.object({
  mode: z.literal("direct_usdc"),
  payerWallet: z.string().refine(isValidSolanaAddress, "Invalid payer wallet."),
  merchantWallet: z.string().refine(isValidSolanaAddress, "Invalid merchant wallet."),
  usdcAmountRaw: z.string().regex(/^\d+$/),
});

const JupiterSwapSchema = z.object({
  mode: z.literal("jupiter_swap"),
  userPublicKey: z.string().refine(isValidSolanaAddress, "Invalid user public key."),
  merchantWallet: z.string().refine(isValidSolanaAddress).optional(),
  quoteResponse: z.record(z.string(), z.unknown()),
});

const BuildBodySchema = z.discriminatedUnion("mode", [DirectUsdcSchema, JupiterSwapSchema]);

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = BuildBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid swap build payload." },
      { status: 400 }
    );
  }

  try {
    if (parsed.data.mode === "direct_usdc") {
      const tx = await buildDirectUsdcPaymentTransaction({
        payerWallet: parsed.data.payerWallet,
        merchantWallet: parsed.data.merchantWallet,
        usdcAmountRaw: BigInt(parsed.data.usdcAmountRaw),
      });
      return NextResponse.json(tx);
    }

    let destinationTokenAccount: string | undefined;
    if (parsed.data.merchantWallet) {
      destinationTokenAccount = await ensureMerchantUsdcDestination(parsed.data.merchantWallet);
    }

    const built = await buildJupiterSwapTransaction({
      quoteResponse: parsed.data.quoteResponse as unknown as JupiterQuoteResponse,
      userPublicKey: parsed.data.userPublicKey,
      destinationTokenAccount,
    });

    return NextResponse.json({
      transactionBase64: built.swapTransaction,
      lastValidBlockHeight: built.lastValidBlockHeight,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to build transaction.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
