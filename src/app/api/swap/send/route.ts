import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";
import { z } from "zod";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import { getSolanaConnection } from "@/lib/server/solana";

const FALLBACK_RPC_URL = "https://solana-rpc.publicnode.com";

const SendSchema = z.object({
  signedTransactionBase64: z.string().trim().min(20).max(8192),
});

function formatBroadcastError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/6001|0x1771|SlippageToleranceExceeded/i.test(msg)) {
    return "Market price moved right before execution. Tap Prepare & Approve again for a fresh quote.";
  }
  if (/InsufficientFundsForRent|InsufficientFunds|0x1\b/i.test(msg)) {
    return "Insufficient SOL balance for this swap plus Solana account rent and network fees.";
  }
  if (/Blockhash not found|block height exceeded/i.test(msg)) {
    return "Transaction expired before broadcast. Tap Prepare again for a fresh blockhash.";
  }
  return msg || "Could not broadcast signed transaction to Solana.";
}

function isOnchainOrSimulationError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /simulation failed|custom program error|0x1771|6001|InsufficientFunds|Blockhash not found|Signature verification/i.test(
    msg
  );
}

export async function POST(req: Request) {
  const rl = await checkRateLimit(req, "swap_send", 20, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = SendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid signed transaction payload." },
      { status: 400 }
    );
  }

  let rawBytes: Uint8Array;
  try {
    rawBytes = Uint8Array.from(Buffer.from(parsed.data.signedTransactionBase64, "base64"));
    if (rawBytes.length < 32) {
      throw new Error("Decoded transaction too short.");
    }
  } catch {
    return NextResponse.json(
      { error: "Malformed base64 signed transaction." },
      { status: 400 }
    );
  }

  try {
    let signature: string;
    try {
      signature = await getSolanaConnection().sendRawTransaction(rawBytes, {
        skipPreflight: false,
        preflightCommitment: "confirmed",
        maxRetries: 3,
      });
    } catch (primaryErr) {
      if (isOnchainOrSimulationError(primaryErr)) {
        return NextResponse.json(
          { error: formatBroadcastError(primaryErr) },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
      const fallbackConn = new Connection(FALLBACK_RPC_URL, "confirmed");
      signature = await fallbackConn.sendRawTransaction(rawBytes, {
        skipPreflight: false,
        preflightCommitment: "confirmed",
        maxRetries: 3,
      });
    }

    return NextResponse.json(
      { signature },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    const status = isOnchainOrSimulationError(err) ? 400 : 502;
    return NextResponse.json(
      { error: formatBroadcastError(err) },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
