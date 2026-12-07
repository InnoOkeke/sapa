import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { watchlistItems } from "@/db/schema";
import { getOnchainTokenPrices, getTokensMultiMetadata } from "@/lib/server/coingecko";
import { isValidSolanaAddress } from "@/lib/server/solana";
import type { WatchlistEntry } from "@/lib/types";

const UpsertWatchlistSchema = z.object({
  walletAddress: z.string().refine(isValidSolanaAddress, "Invalid Solana wallet address."),
  mint: z.string().refine(isValidSolanaAddress, "Invalid Solana token mint address."),
  kind: z.enum(["token", "stock", "commodity"]),
  symbol: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(120),
  imageUrl: z.string().trim().url().optional().nullable(),
});

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const wallet = (searchParams.get("wallet") || "").trim();
  if (!isValidSolanaAddress(wallet)) {
    return NextResponse.json({ error: "Valid wallet query param is required." }, { status: 400 });
  }

  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(watchlistItems)
      .where(eq(watchlistItems.walletAddress, wallet))
      .orderBy(desc(watchlistItems.createdAt))
      .limit(100);

    const mints = rows.map((r) => r.mint);
    const [pricesMap, metaMap] =
      mints.length > 0
        ? await Promise.all([
            getOnchainTokenPrices(mints).catch(() => ({})),
            getTokensMultiMetadata(mints).catch(() => ({})),
          ])
        : [{}, {}];

    const typedPrices = pricesMap as Awaited<ReturnType<typeof getOnchainTokenPrices>>;
    const typedMeta = metaMap as Awaited<ReturnType<typeof getTokensMultiMetadata>>;

    const items: WatchlistEntry[] = rows.map((row) => {
      const priceInfo = typedPrices[row.mint];
      const meta = typedMeta[row.mint];
      const kind =
        row.kind === "stock" || row.kind === "commodity" ? row.kind : "token";

      return {
        id: row.id,
        walletAddress: row.walletAddress,
        mint: row.mint,
        kind,
        symbol: row.symbol,
        name: row.name,
        imageUrl: row.imageUrl || meta?.imageUrl || null,
        createdAt: row.createdAt.toISOString(),
        priceUsd: priceInfo?.priceUsd ?? meta?.priceUsd ?? null,
        change24hPct: priceInfo?.change24hPct ?? meta?.priceChangePct.h24 ?? null,
        volume24hUsd: priceInfo?.volume24hUsd ?? meta?.volume24hUsd ?? null,
        liquidityUsd: meta?.totalReserveUsd ?? meta?.topPoolReserveUsd ?? null,
        marketCapUsd: priceInfo?.marketCapUsd ?? meta?.marketCapUsd ?? null,
        decimals: meta?.decimals ?? (kind === "token" ? 6 : 8),
      };
    });

    return NextResponse.json({
      updatedAt: new Date().toISOString(),
      items,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load watchlist.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = UpsertWatchlistSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid watchlist payload." },
      { status: 400 }
    );
  }

  const { walletAddress, mint, kind, symbol, name, imageUrl } = parsed.data;
  const id = `${walletAddress}:${mint}`;

  try {
    const db = getDb();
    const [saved] = await db
      .insert(watchlistItems)
      .values({
        id,
        walletAddress,
        mint,
        kind,
        symbol,
        name,
        imageUrl: imageUrl || null,
      })
      .onConflictDoUpdate({
        target: watchlistItems.id,
        set: {
          kind,
          symbol,
          name,
          imageUrl: imageUrl || null,
        },
      })
      .returning();

    return NextResponse.json(
      {
        item: {
          ...saved,
          createdAt: saved.createdAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save watchlist item.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const { searchParams } = new URL(req.url);
  const wallet = (searchParams.get("wallet") || "").trim();
  const mint = (searchParams.get("mint") || "").trim();

  if (!isValidSolanaAddress(wallet) || !isValidSolanaAddress(mint)) {
    return NextResponse.json(
      { error: "Valid wallet and mint query params are required." },
      { status: 400 }
    );
  }

  try {
    const db = getDb();
    await db
      .delete(watchlistItems)
      .where(and(eq(watchlistItems.walletAddress, wallet), eq(watchlistItems.mint, mint)));

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to remove watchlist item.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
