import { NextResponse } from "next/server";

export const ACTIONS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": "2.2",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

export function actionsJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: ACTIONS_HEADERS });
}

export function actionsOptions(): NextResponse {
  return new NextResponse(null, { status: 204, headers: ACTIONS_HEADERS });
}
