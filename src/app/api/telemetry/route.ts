import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { clientEvents } from "@/db/schema";
import { checkRateLimit, rateLimitResponse } from "@/lib/server/rate-limit";

const TelemetrySchema = z.object({
  kind: z.enum(["wallet_error", "swap_error", "confirm_timeout"]),
  code: z.string().trim().max(64).optional().nullable(),
  message: z.string().trim().min(1).max(400),
  walletName: z.string().trim().max(64).optional().nullable(),
  walletAddress: z.string().trim().max(64).optional().nullable(),
  path: z.string().trim().max(200).optional().nullable(),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(req, "telemetry", 30, 60);
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSec);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = TelemetrySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid telemetry payload." },
      { status: 400 }
    );
  }

  const userAgent = req.headers.get("user-agent")?.slice(0, 240) || null;

  try {
    const db = getDb();
    await db.insert(clientEvents).values({
      kind: parsed.data.kind,
      code: parsed.data.code || null,
      message: parsed.data.message,
      walletName: parsed.data.walletName || null,
      walletAddress: parsed.data.walletAddress || null,
      path: parsed.data.path || null,
      userAgent,
    });

    return NextResponse.json(
      { ok: true },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    // Telemetry failures should not break user sessions
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
