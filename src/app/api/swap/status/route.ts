import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";
import { getSolanaConnection } from "@/lib/server/solana";

const SIGNATURE_RE = /^[1-9A-HJ-NP-Za-km-z]{64,96}$/;
const FALLBACK_RPC_URL = "https://solana-rpc.publicnode.com";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const signature = (searchParams.get("signature") || "").trim();

  if (!SIGNATURE_RE.test(signature)) {
    return NextResponse.json({ error: "Invalid transaction signature." }, { status: 400 });
  }

  try {
    let statusValue = null;
    try {
      const result = await getSolanaConnection().getSignatureStatuses([signature], {
        searchTransactionHistory: true,
      });
      statusValue = result.value[0] ?? null;
    } catch {
      const fallbackConn = new Connection(FALLBACK_RPC_URL, "confirmed");
      const result = await fallbackConn.getSignatureStatuses([signature], {
        searchTransactionHistory: true,
      });
      statusValue = result.value[0] ?? null;
    }

    const status = statusValue?.confirmationStatus ?? null;
    const finalized = status === "finalized";
    const confirmed = status === "confirmed" || finalized;
    const err = statusValue?.err ? JSON.stringify(statusValue.err) : null;

    return NextResponse.json(
      {
        confirmed,
        finalized,
        status,
        err,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to check transaction confirmation.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
