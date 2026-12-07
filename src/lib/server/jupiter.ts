import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { PublicKey, Transaction } from "@solana/web3.js";
import {
  USDC_DECIMALS,
  USDC_MINT,
  getSolanaConnection,
  getUsdcAtaStatus,
} from "@/lib/server/solana";

const JUPITER_BASE = "https://lite-api.jup.ag/swap/v1";

export interface JupiterQuoteResponse {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: "ExactIn" | "ExactOut";
  slippageBps: number;
  priceImpactPct: string;
  swapUsdValue?: string;
  routePlan?: Array<{
    swapInfo?: {
      label?: string;
      inputMint?: string;
      outputMint?: string;
    };
    percent?: number;
  }>;
  [key: string]: unknown;
}

/**
 * Request a live Solana Mainnet swap quote from Jupiter.
 */
export async function getJupiterQuote(params: {
  inputMint: string;
  outputMint: string;
  amountRaw: string;
  swapMode?: "ExactIn" | "ExactOut";
  slippageBps?: number;
}): Promise<JupiterQuoteResponse> {
  const qs = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    amount: params.amountRaw,
    swapMode: params.swapMode || "ExactIn",
    slippageBps: String(params.slippageBps ?? 100),
  });

  const res = await fetch(`${JUPITER_BASE}/quote?${qs.toString()}`, {
    headers: { accept: "application/json" },
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Jupiter quote failed (${res.status}): ${body.slice(0, 220)}`);
  }

  return (await res.json()) as JupiterQuoteResponse;
}

/**
 * Translate Jupiter simulationError payloads into plain-English user errors.
 */
function formatSimulationError(simErr: unknown): string {
  const raw =
    typeof simErr === "string"
      ? simErr
      : typeof simErr === "object" && simErr !== null
      ? `${(simErr as { errorCode?: string }).errorCode || ""} ${
          (simErr as { error?: string }).error || ""
        } ${JSON.stringify(simErr)}`
      : String(simErr);

  if (/InsufficientFundsForRent|InsufficientFunds|0x1\b/i.test(raw)) {
    return "Insufficient SOL balance to cover the swap plus Solana account rent and network fees.";
  }
  if (/6001|0x1771|Slippage/i.test(raw)) {
    return "Market price moved right before confirmation. Tap Swap again to fetch a fresh quote.";
  }
  return `Swap simulation failed before signing: ${raw.slice(0, 180)}`;
}

/**
 * Build an unsigned Mainnet Jupiter swap transaction ready for wallet signature.
 */
export async function buildJupiterSwapTransaction(params: {
  quoteResponse: JupiterQuoteResponse;
  userPublicKey: string;
  destinationTokenAccount?: string;
}): Promise<{ swapTransaction: string; lastValidBlockHeight: number }> {
  const res = await fetch(`${JUPITER_BASE}/swap`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      quoteResponse: params.quoteResponse,
      userPublicKey: params.userPublicKey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      dynamicSlippage: true,
      prioritizationFeeLamports: {
        priorityLevelWithMaxLamports: {
          maxLamports: 1_000_000,
          priorityLevel: "medium",
        },
      },
      ...(params.destinationTokenAccount
        ? { destinationTokenAccount: params.destinationTokenAccount }
        : {}),
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Jupiter swap build failed (${res.status}): ${body.slice(0, 220)}`);
  }

  const data = (await res.json()) as {
    swapTransaction?: string;
    lastValidBlockHeight?: number;
    simulationError?: { errorCode?: string; error?: string } | string | null;
  };

  if (data.simulationError) {
    throw new Error(formatSimulationError(data.simulationError));
  }

  if (!data.swapTransaction) {
    throw new Error("Jupiter did not return a swapTransaction payload.");
  }

  return {
    swapTransaction: data.swapTransaction,
    lastValidBlockHeight: data.lastValidBlockHeight ?? 0,
  };
}

/**
 * Build a direct Mainnet USDC SPL transfer transaction for an invoice when payer pays in USDC.
 */
export async function buildDirectUsdcPaymentTransaction(params: {
  payerWallet: string;
  merchantWallet: string;
  usdcAmountRaw: bigint;
}): Promise<{ transactionBase64: string; lastValidBlockHeight: number }> {
  const connection = getSolanaConnection();
  const payer = new PublicKey(params.payerWallet);
  const merchant = new PublicKey(params.merchantWallet);
  const usdcMint = new PublicKey(USDC_MINT);

  const payerAta = getAssociatedTokenAddressSync(usdcMint, payer, false, TOKEN_PROGRAM_ID);
  const merchantAta = getAssociatedTokenAddressSync(
    usdcMint,
    merchant,
    false,
    TOKEN_PROGRAM_ID
  );

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({
    feePayer: payer,
    recentBlockhash: blockhash,
  });

  tx.add(
    createAssociatedTokenAccountIdempotentInstruction(
      payer,
      merchantAta,
      merchant,
      usdcMint,
      TOKEN_PROGRAM_ID
    ),
    createTransferCheckedInstruction(
      payerAta,
      usdcMint,
      merchantAta,
      payer,
      params.usdcAmountRaw,
      USDC_DECIMALS,
      [],
      TOKEN_PROGRAM_ID
    )
  );

  const serialized = tx.serialize({
    requireAllSignatures: false,
    verifySignatures: false,
  });

  return {
    transactionBase64: Buffer.from(serialized).toString("base64"),
    lastValidBlockHeight,
  };
}

/**
 * Ensure merchant USDC ATA status is checked before settling an ExactOut Jupiter swap.
 */
export async function ensureMerchantUsdcDestination(merchantWallet: string): Promise<string> {
  const status = await getUsdcAtaStatus(merchantWallet);
  if (!status.exists) {
    throw new Error(
      "The merchant's Solana wallet does not have an initialized USDC account yet. Either pay directly in USDC first (which initializes it automatically) or ask the merchant to initialize USDC."
    );
  }
  return status.ataAddress;
}
