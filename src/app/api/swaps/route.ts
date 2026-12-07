import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";
import { z } from "zod";
import { getDb } from "@/db";
import { swaps } from "@/db/schema";
import { getSolanaConnection, isValidSolanaAddress } from "@/lib/server/solana";
import type { SwapReceiptItem } from "@/lib/types";

const SIGNATURE_RE = /^[1-9A-HJ-NP-Za-km-z]{64,96}$/;
const FALLBACK_RPC_URL = "https://solana-rpc.publicnode.com";

const CreateSwapSchema = z.object({
  signature: z.string().trim().regex(SIGNATURE_RE, "Invalid Solana signature."),
  walletAddress: z.string().refine(isValidSolanaAddress, "Invalid wallet address."),
  side: z.enum(["buy", "sell", "swap"]),
  source: z.enum(["markets", "shield", "pay"]),
  inputMint: z.string().refine(isValidSolanaAddress, "Invalid input mint."),
  outputMint: z.string().refine(isValidSolanaAddress, "Invalid output mint."),
  inputSymbol: z.string().trim().min(1).max(32),
  outputSymbol: z.string().trim().min(1).max(32),
  inputAmount: z.number().finite().nonnegative(),
  outputAmount: z.number().finite().nonnegative(),
  inputUsd: z.number().finite().nonnegative().nullable().optional(),
  slippageBps: z.number().int().min(10).max(500).default(100),
  status: z.enum(["PENDING", "CONFIRMED", "FAILED"]).default("PENDING"),
});

const VerifySwapSchema = z.object({
  signature: z.string().trim().regex(SIGNATURE_RE, "Invalid Solana signature."),
});

function serializeSwapRow(row: typeof swaps.$inferSelect): SwapReceiptItem {
  const side = row.side === "buy" || row.side === "sell" ? row.side : "swap";
  const source =
    row.source === "markets" || row.source === "shield" ? row.source : "pay";
  const status =
    row.status === "CONFIRMED" || row.status === "FAILED" ? row.status : "PENDING";
  return {
    signature: row.signature,
    walletAddress: row.walletAddress,
    side,
    source,
    inputMint: row.inputMint,
    outputMint: row.outputMint,
    inputSymbol: row.inputSymbol,
    outputSymbol: row.outputSymbol,
    inputAmount: row.inputAmount,
    outputAmount: row.outputAmount,
    inputUsd: row.inputUsd ?? null,
    slippageBps: row.slippageBps,
    status,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const wallet = (searchParams.get("wallet") || "").trim();
  if (!isValidSolanaAddress(wallet)) {
    return NextResponse.json(
      { error: "Valid wallet query param is required." },
      { status: 400 }
    );
  }

  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(swaps)
      .where(eq(swaps.walletAddress, wallet))
      .orderBy(desc(swaps.createdAt))
      .limit(30);

    return NextResponse.json(
      { swaps: rows.map(serializeSwapRow) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load swap receipts.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = CreateSwapSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid swap receipt payload." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  try {
    const db = getDb();
    const [saved] = await db
      .insert(swaps)
      .values({
        signature: d.signature,
        walletAddress: d.walletAddress,
        side: d.side,
        source: d.source,
        inputMint: d.inputMint,
        outputMint: d.outputMint,
        inputSymbol: d.inputSymbol,
        outputSymbol: d.outputSymbol,
        inputAmount: d.inputAmount,
        outputAmount: d.outputAmount,
        inputUsd: d.inputUsd ?? null,
        slippageBps: d.slippageBps,
        status: d.status,
      })
      .onConflictDoUpdate({
        target: swaps.signature,
        set: {
          status: d.status,
          outputAmount: d.outputAmount,
        },
      })
      .returning();

    return NextResponse.json(
      { swap: serializeSwapRow(saved) },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save swap receipt.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = VerifySwapSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid signature." },
      { status: 400 }
    );
  }

  const { signature } = parsed.data;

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

    let nextStatus: "PENDING" | "CONFIRMED" | "FAILED" = "PENDING";
    if (statusValue?.err) {
      nextStatus = "FAILED";
    } else if (
      statusValue?.confirmationStatus === "confirmed" ||
      statusValue?.confirmationStatus === "finalized"
    ) {
      nextStatus = "CONFIRMED";
    }

    if (nextStatus !== "PENDING") {
      const db = getDb();
      await db
        .update(swaps)
        .set({ status: nextStatus })
        .where(eq(swaps.signature, signature));
    }

    return NextResponse.json(
      { signature, status: nextStatus },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to verify swap status.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
