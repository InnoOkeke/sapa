import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";
import {
  buildWalletHygieneTransaction,
  isValidSolanaAddress,
} from "@/lib/server/solana";

const HygieneBodySchema = z.object({
  walletAddress: z.string().refine(isValidSolanaAddress, "Invalid Solana wallet address"),
  action: z.enum(["reclaim_sol", "revoke_approvals"]),
  targets: z
    .array(
      z.object({
        tokenAccount: z.string().refine(isValidSolanaAddress, "Invalid token account"),
        program: z.enum(["spl-token", "token-2022"]),
      })
    )
    .min(1, "Select at least one token account")
    .max(12, "Maximum 12 accounts per transaction"),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(req, "shield_wallet_hygiene", 20, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = HygieneBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid hygiene request." },
      { status: 400 }
    );
  }

  try {
    const result = await buildWalletHygieneTransaction({
      ownerAddress: parsed.data.walletAddress,
      action: parsed.data.action,
      targets: parsed.data.targets,
    });
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to build Solana hygiene transaction.";
    const status = /No eligible|No active revocable/i.test(message) ? 409 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
