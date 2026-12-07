interface RateWindowEntry {
  count: number;
  resetAtMs: number;
}

interface KvLike {
  get: <T = unknown>(key: string, type: "json") => Promise<T | null>;
  put: (
    key: string,
    value: string,
    options?: { expirationTtl?: number }
  ) => Promise<void>;
}

const MAX_BUCKETS = 2000;
const MEMORY_WINDOWS = new Map<string, RateWindowEntry>();

/**
 * Extract client IP from Cloudflare or standard proxy headers.
 */
export function getClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }

  return "anon";
}

async function getKvOptional(): Promise<KvLike | null> {
  try {
    const mod = await import("@opennextjs/cloudflare");
    const ctx = await mod.getCloudflareContext({ async: true });
    const env = ctx?.env as Record<string, unknown> | undefined;
    const kv = env?.SAPA_CACHE as KvLike | undefined;
    if (kv && typeof kv.get === "function" && typeof kv.put === "function") {
      return kv;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Check per-IP sliding window rate limit using in-isolate memory + Cloudflare KV.
 */
export async function checkRateLimit(
  req: Request,
  bucket: string,
  maxRequests: number,
  windowSeconds = 60
): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }> {
  const nowMs = Date.now();
  const windowMs = Math.max(1, windowSeconds) * 1000;
  const windowId = Math.floor(nowMs / windowMs);
  const resetAtMs = (windowId + 1) * windowMs;
  const retryAfterSec = Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000));

  const ip = getClientIp(req);
  const key = `rl:${bucket}:${ip}:${windowId}`;

  const existing = MEMORY_WINDOWS.get(key);
  let count = existing && nowMs < existing.resetAtMs ? existing.count : 0;

  const kv = count === 0 ? await getKvOptional() : null;
  if (kv && count === 0) {
    try {
      const kvData = await kv.get<{ count?: number }>(key, "json");
      if (kvData && typeof kvData.count === "number") {
        count = kvData.count;
      }
    } catch {
      // Ignore KV read error
    }
  }

  const nextCount = count + 1;

  if (MEMORY_WINDOWS.size >= MAX_BUCKETS && !MEMORY_WINDOWS.has(key)) {
    const oldestKey = MEMORY_WINDOWS.keys().next().value;
    if (oldestKey) MEMORY_WINDOWS.delete(oldestKey);
  }
  MEMORY_WINDOWS.set(key, { count: nextCount, resetAtMs });

  if (kv) {
    try {
      await kv.put(key, JSON.stringify({ count: nextCount }), {
        expirationTtl: Math.max(60, windowSeconds * 2),
      });
    } catch {
      // Ignore KV write error
    }
  }

  const allowed = nextCount <= maxRequests;
  const remaining = Math.max(0, maxRequests - nextCount);

  return { allowed, remaining, retryAfterSec };
}

/**
 * Standard HTTP 429 response when a client exceeds an endpoint's rate limit.
 */
export function rateLimitResponse(retryAfterSec: number): Response {
  return Response.json(
    { error: "Too many requests. Please wait a moment and try again." },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSec),
        "Cache-Control": "no-store",
      },
    }
  );
}

/**
 * Reset in-memory rate-limit counters (intended for unit tests).
 */
export function resetRateLimitMemoryForTest(): void {
  MEMORY_WINDOWS.clear();
}
