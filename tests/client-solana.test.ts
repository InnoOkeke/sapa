import assert from "node:assert/strict";
import test from "node:test";
import { encodeBase58, normalizeSolanaSignature } from "../src/lib/solana-sig.ts";

test("passes through canonical Base58 Solana signatures unchanged", () => {
  const sig =
    "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";
  assert.equal(normalizeSolanaSignature(`  ${sig}  `), sig);
});

test("encodes leading zero bytes cleanly in Base58", () => {
  const bytes = new Uint8Array([0, 0, 1, 2]);
  assert.equal(encodeBase58(bytes).startsWith("11"), true);
});

test("converts 64-byte MWA Base64 signatures into valid Base58 signatures", () => {
  const raw = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    raw[i] = (i * 7 + 3) % 256;
  }
  const expectedBase58 = encodeBase58(raw);
  const base64Sig = Buffer.from(raw).toString("base64");

  const normalized = normalizeSolanaSignature(base64Sig);
  assert.equal(normalized, expectedBase58);
  assert.match(normalized, /^[1-9A-HJ-NP-Za-km-z]{64,96}$/);
});
