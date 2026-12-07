import { NextResponse } from "next/server";
import { z } from "zod";
import { getTokensMultiMetadata, type TokenMultiMeta } from "@/lib/server/coingecko";
import { getJupiterQuote } from "@/lib/server/jupiter";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import { USDC_MINT, WSOL_MINT, isValidSolanaAddress } from "@/lib/server/solana";

const QuoteSchema = z.object({
  inputMint: z.string().refine(isValidSolanaAddress, "Invalid input mint."),
  outputMint: z.string().refine(isValidSolanaAddress, "Invalid output mint."),
  amountRaw: z.string().regex(/^\d+$/, "amountRaw must be a positive integer string."),
  swapMode: z.enum(["ExactIn", "ExactOut"]).optional(),
  slippageBps: z.number().int().min(10).max(500).optional(),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(req, "swap_quote", 45, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = QuoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid quote request." },
      { status: 400 }
    );
  }

  const { inputMint, outputMint, amountRaw, swapMode, slippageBps } = parsed.data;

  try {
    const mintsToInspect = [inputMint, outputMint].filter(
      (m) => m !== WSOL_MINT && m !== USDC_MINT
    );

    const [metaMap, quote] = await Promise.all([
      mintsToInspect.length > 0
        ? getTokensMultiMetadata(mintsToInspect)
        : Promise.resolve({} as Record<string, TokenMultiMeta>),
      getJupiterQuote({ inputMint, outputMint, amountRaw, swapMode, slippageBps }),
    ]);

    const inputMeta = metaMap[inputMint];
    const outputMeta = metaMap[outputMint];

    const inputLiquidityUsd = inputMeta?.totalReserveUsd ?? inputMeta?.topPoolReserveUsd ?? null;
    const outputLiquidityUsd =
      outputMeta?.totalReserveUsd ?? outputMeta?.topPoolReserveUsd ?? null;

    const minCheckedLiquidity =
      [inputLiquidityUsd, outputLiquidityUsd].filter((v): v is number => v !== null).sort(
        (a, b) => a - b
      )[0] ?? null;

    const priceImpactPct = Number(quote.priceImpactPct || "0");
    const liquidityWarning =
      minCheckedLiquidity !== null && minCheckedLiquidity < 15_000
        ? `Thin Solana DEX liquidity ($${Math.round(minCheckedLiquidity).toLocaleString("en-US")}). Expect high slippage.`
        : priceImpactPct > 3
        ? `High swap price impact (${priceImpactPct.toFixed(2)}%).`
        : null;

    return NextResponse.json({
      quote,
      liquidity: {
        inputLiquidityUsd,
        outputLiquidityUsd,
        warning: liquidityWarning,
        isLowLiquidity: minCheckedLiquidity !== null && minCheckedLiquidity < 10_000,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch swap quote.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
