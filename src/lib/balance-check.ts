import type { WalletHolding } from "@/lib/types";

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export interface SwapBalanceCheck {
  sufficient: boolean;
  reason: string | null;
  inputBalanceUi: number;
  solBalanceUi: number;
  solReserveUi: number;
  maxSpendableUi: number;
}

/**
 * Evaluate whether the connected wallet has enough input balance AND enough SOL
 * to cover network fees, WSOL wrap rent, and potential destination ATA creation.
 */
export function evaluateSwapBalance(params: {
  inputMint: string;
  outputMint: string;
  inputSymbol: string;
  inputDecimals: number;
  amountUi: number;
  amountRaw?: string | null;
  holdings: WalletHolding[];
}): SwapBalanceCheck {
  const { inputMint, outputMint, inputSymbol, amountUi, amountRaw, holdings } = params;

  const inputHolding = holdings.find((h) => h.mint === inputMint) || null;
  const solHolding = holdings.find((h) => h.mint === WSOL_MINT) || null;

  const inputBalanceUi = inputHolding?.uiAmount ?? 0;
  const solBalanceUi = solHolding?.uiAmount ?? 0;
  const hasOutputToken = holdings.some((h) => h.mint === outputMint && h.uiAmount > 0);

  const solReserveUi =
    inputMint === WSOL_MINT
      ? hasOutputToken
        ? 0.0025
        : 0.0045
      : hasOutputToken || outputMint === WSOL_MINT
      ? 0.0005
      : 0.0025;

  const maxSpendableUi =
    inputMint === WSOL_MINT
      ? Math.max(0, Number((solBalanceUi - solReserveUi).toFixed(6)))
      : inputBalanceUi;

  if (!Number.isFinite(amountUi) || amountUi <= 0) {
    return {
      sufficient: true,
      reason: null,
      inputBalanceUi,
      solBalanceUi,
      solReserveUi,
      maxSpendableUi,
    };
  }

  let hasEnoughInput = false;
  if (
    amountRaw &&
    /^\d+$/.test(amountRaw) &&
    inputHolding?.rawAmount &&
    /^\d+$/.test(inputHolding.rawAmount)
  ) {
    hasEnoughInput = BigInt(inputHolding.rawAmount) >= BigInt(amountRaw);
  } else {
    hasEnoughInput = inputBalanceUi + 1e-12 >= amountUi;
  }

  if (!hasEnoughInput) {
    const formattedBal = inputBalanceUi.toLocaleString("en-US", {
      maximumFractionDigits: inputMint === WSOL_MINT ? 4 : 6,
    });
    return {
      sufficient: false,
      reason: `Insufficient ${inputSymbol}: you have ${formattedBal} ${inputSymbol} in your connected wallet.`,
      inputBalanceUi,
      solBalanceUi,
      solReserveUi,
      maxSpendableUi,
    };
  }

  if (inputMint === WSOL_MINT) {
    if (solBalanceUi + 1e-9 < amountUi + solReserveUi) {
      return {
        sufficient: false,
        reason: `Insufficient SOL: you have ${solBalanceUi.toFixed(
          4
        )} SOL. Keep ~${solReserveUi.toFixed(
          4
        )} SOL for Solana fees & account rent (max buy: ${maxSpendableUi.toFixed(4)} SOL).`,
        inputBalanceUi,
        solBalanceUi,
        solReserveUi,
        maxSpendableUi,
      };
    }
  } else if (solBalanceUi + 1e-9 < solReserveUi) {
    return {
      sufficient: false,
      reason: `You need at least ${solReserveUi.toFixed(
        4
      )} SOL in your wallet for Solana network fees & token account setup (you have ${solBalanceUi.toFixed(
        4
      )} SOL).`,
      inputBalanceUi,
      solBalanceUi,
      solReserveUi,
      maxSpendableUi,
    };
  }

  return {
    sufficient: true,
    reason: null,
    inputBalanceUi,
    solBalanceUi,
    solReserveUi,
    maxSpendableUi,
  };
}
