import assert from "node:assert/strict";
import test from "node:test";
import {
  checkRateLimit,
  resetRateLimitMemoryForTest,
} from "../src/lib/server/rate-limit.ts";

function fakeRequest(ip: string): Request {
  return new Request("https://sapa.example.com/api/swap/quote", {
    headers: { "cf-connecting-ip": ip },
  });
}

test("allows requests up to limit then blocks with retryAfterSec >= 1", async () => {
  resetRateLimitMemoryForTest();
  const req = fakeRequest("203.0.113.10");

  const r1 = await checkRateLimit(req, "test_bucket", 2, 60);
  const r2 = await checkRateLimit(req, "test_bucket", 2, 60);
  const r3 = await checkRateLimit(req, "test_bucket", 2, 60);

  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 1);

  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);

  assert.equal(r3.allowed, false);
  assert.equal(r3.remaining, 0);
  assert.equal(r3.retryAfterSec >= 1, true);
});

test("isolates counters across distinct client IPs and buckets", async () => {
  resetRateLimitMemoryForTest();

  const a1 = await checkRateLimit(fakeRequest("203.0.113.1"), "bucket_a", 1, 60);
  const a2 = await checkRateLimit(fakeRequest("203.0.113.1"), "bucket_a", 1, 60);
  const b1 = await checkRateLimit(fakeRequest("203.0.113.2"), "bucket_a", 1, 60);
  const otherBucket = await checkRateLimit(fakeRequest("203.0.113.1"), "bucket_b", 1, 60);

  assert.equal(a1.allowed, true);
  assert.equal(a2.allowed, false);
  assert.equal(b1.allowed, true);
  assert.equal(otherBucket.allowed, true);
});
