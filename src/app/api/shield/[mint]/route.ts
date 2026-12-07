import { NextResponse } from "next/server";
import { getTokenSafetyAudit } from "@/lib/server/coingecko";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import { attachAndRecordShieldHistory } from "@/lib/server/shield-history";
import { isValidSolanaAddress } from "@/lib/server/solana";

export async function GET(
  req: Request,
  context: { params: Promise<{ mint: string }> }
) {
  const rl = await checkRateLimit(req, "shield_single", 30, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  const { mint } = await context.params;
  if (!isValidSolanaAddress(mint)) {
    return NextResponse.json({ error: "Invalid Solana token mint address." }, { status: 400 });
  }

  try {
    const rawReport = await getTokenSafetyAudit(mint);
    const report = await attachAndRecordShieldHistory(rawReport);
    return NextResponse.json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to audit token.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
