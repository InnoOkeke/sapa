import { NextResponse } from "next/server";
import { getTokenSafetyAudit } from "@/lib/server/coingecko";
import { isValidSolanaAddress } from "@/lib/server/solana";

export async function GET(
  _req: Request,
  context: { params: Promise<{ mint: string }> }
) {
  const { mint } = await context.params;
  if (!isValidSolanaAddress(mint)) {
    return NextResponse.json({ error: "Invalid Solana token mint address." }, { status: 400 });
  }

  try {
    const report = await getTokenSafetyAudit(mint);
    return NextResponse.json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to audit token.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
