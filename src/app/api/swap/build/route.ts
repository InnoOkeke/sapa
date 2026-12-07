import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildDirectUsdcPaymentTransaction,
  buildJupiterSwapTransaction,
  ensureMerchantUsdcDestination,
  type JupiterQuoteResponse,
} from "@/lib/server/jupiter";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import {
  USDC_MINT,
  WSOL_MINT,
  getWalletBalances,
  isValidSolanaAddress,
} from "@/lib/server/solana";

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
  const rl = await checkRateLimit(req, "swap_build", 20, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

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
      const balances = await getWalletBalances(parsed.data.payerWallet);
      const usdcEntry = balances.find((b) => b.mint === USDC_MINT);
      const solEntry = balances.find((b) => b.mint === WSOL_MINT);

      if (BigInt(usdcEntry?.rawAmount || "0") < BigInt(parsed.data.usdcAmountRaw)) {
        return NextResponse.json(
          { error: "Insufficient USDC balance in your connected wallet." },
          { status: 400 }
        );
      }
      if (BigInt(solEntry?.rawAmount || "0") < BigInt(500_000)) {
        return NextResponse.json(
          { error: "You need at least 0.0005 SOL in your wallet to cover Solana network fees." },
          { status: 400 }
        );
      }

      const tx = await buildDirectUsdcPaymentTransaction({
        payerWallet: parsed.data.payerWallet,
        merchantWallet: parsed.data.merchantWallet,
        usdcAmountRaw: BigInt(parsed.data.usdcAmountRaw),
      });
      return NextResponse.json(tx);
    }

    const q = parsed.data.quoteResponse;
    const inputMint = typeof q.inputMint === "string" ? q.inputMint : "";
    const outputMint = typeof q.outputMint === "string" ? q.outputMint : "";
    const inAmount = typeof q.inAmount === "string" ? q.inAmount : "";
    const otherAmountThreshold =
      typeof q.otherAmountThreshold === "string" ? q.otherAmountThreshold : "";
    const swapMode = typeof q.swapMode === "string" ? q.swapMode : "ExactIn";

    if (!isValidSolanaAddress(inputMint) || !isValidSolanaAddress(outputMint) || !/^\d+$/.test(inAmount)) {
      return NextResponse.json({ error: "Invalid Jupiter quote payload." }, { status: 400 });
    }

    const balances = await getWalletBalances(parsed.data.userPublicKey);
    const requiredRaw =
      swapMode === "ExactOut" && /^\d+$/.test(otherAmountThreshold)
        ? BigInt(otherAmountThreshold)
        : BigInt(inAmount);

    const inputEntry = balances.find((b) => b.mint === inputMint);
    const solEntry = balances.find((b) => b.mint === WSOL_MINT);

    if (BigInt(inputEntry?.rawAmount || "0") < requiredRaw) {
      return NextResponse.json(
        { error: "Insufficient balance in your connected wallet for this swap." },
        { status: 400 }
      );
    }

    const solLamports = BigInt(solEntry?.rawAmount || "0");
    const hasOutputToken = balances.some(
      (b) => b.mint === outputMint && BigInt(b.rawAmount) > BigInt(0)
    );

    if (inputMint === WSOL_MINT) {
      const minSolBuffer = hasOutputToken ? BigInt(2_500_000) : BigInt(4_200_000);
      if (solLamports < requiredRaw + minSolBuffer) {
        return NextResponse.json(
          {
            error: `Insufficient SOL for swap plus Solana network & account setup fees. You have ${(
              Number(solLamports) / 1e9
            ).toFixed(4)} SOL; keep at least ${(Number(minSolBuffer) / 1e9).toFixed(
              4
            )} SOL for fees and rent.`,
          },
          { status: 400 }
        );
      }
    } else {
      const minSolGas =
        hasOutputToken || outputMint === WSOL_MINT ? BigInt(500_000) : BigInt(2_200_000);
      if (solLamports < minSolGas) {
        return NextResponse.json(
          {
            error: `You need at least ${(Number(minSolGas) / 1e9).toFixed(
              4
            )} SOL in your wallet for Solana network fees and token account setup.`,
          },
          { status: 400 }
        );
      }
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
