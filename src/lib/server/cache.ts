import { getCloudflareContext } from "@opennextjs/cloudflare";

export type CacheStatus = "HIT-RAM" | "HIT-KV" | "MISS";

interface MemoryEntry {
  expiresAt: number;
  value: unknown;
}

interface KvNamespaceLike {
  get: <T = unknown>(key: string, type: "json") => Promise<T | null>;
  put: (
    key: string,
    value: string,
    options?: { expirationTtl?: number }
  ) => Promise<void>;
}

const MAX_RAM_ENTRIES = 250;
const MEMORY_CACHE = new Map<string, MemoryEntry>();
const INFLIGHT = new Map<string, Promise<unknown>>();

function setRam(key: string, value: unknown, ttlSeconds: number): void {
  if (MEMORY_CACHE.has(key)) {
    MEMORY_CACHE.delete(key);
  } else if (MEMORY_CACHE.size >= MAX_RAM_ENTRIES) {
    const oldestKey = MEMORY_CACHE.keys().next().value;
    if (oldestKey) MEMORY_CACHE.delete(oldestKey);
  }
  MEMORY_CACHE.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

async function getKvNamespace(): Promise<KvNamespaceLike | null> {
  try {
    const ctx = await getCloudflareContext({ async: true });
    const env = ctx?.env as Record<string, unknown> | undefined;
    const kv = env?.SAPA_CACHE as KvNamespaceLike | undefined;
    if (kv && typeof kv.get === "function" && typeof kv.put === "function") {
      return kv;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 3-layer global cache:
 * 1. Isolate RAM Map (sub-millisecond)
 * 2. Cloudflare KV (`SAPA_CACHE`, edge-global across Worker isolates, min TTL 60s)
 * 3. In-flight promise deduplication so concurrent bursts trigger 1 upstream CoinGecko call.
 */
export async function cachedFetchWithMeta<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>
): Promise<{ value: T; cacheStatus: CacheStatus }> {
  const now = Date.now();
  const ramHit = MEMORY_CACHE.get(key);
  if (ramHit && now < ramHit.expiresAt) {
    return { value: ramHit.value as T, cacheStatus: "HIT-RAM" };
  }
  if (ramHit) {
    MEMORY_CACHE.delete(key);
  }

  const kv = await getKvNamespace();
  if (kv) {
    try {
      const kvValue = await kv.get<T>(key, "json");
      if (kvValue !== null && kvValue !== undefined) {
        setRam(key, kvValue, ttlSeconds);
        return { value: kvValue, cacheStatus: "HIT-KV" };
      }
    } catch {
      // Fall through cleanly if KV read transiently fails
    }
  }

  const existing = INFLIGHT.get(key) as Promise<T> | undefined;
  if (existing) {
    const value = await existing;
    return { value, cacheStatus: "HIT-RAM" };
  }

  const pending = (async () => {
    const fresh = await fetcher();
    setRam(key, fresh, ttlSeconds);
    if (kv && ttlSeconds > 0) {
      const kvTtl = Math.max(60, Math.round(ttlSeconds));
      try {
        await kv.put(key, JSON.stringify(fresh), { expirationTtl: kvTtl });
      } catch {
        // Ignore KV write failures (e.g. local dev or transient quota/size skip)
      }
    }
    return fresh;
  })();

  INFLIGHT.set(key, pending);
  try {
    const value = await pending;
    return { value, cacheStatus: "MISS" };
  } finally {
    INFLIGHT.delete(key);
  }
}

/**
 * Convenience wrapper returning only the cached or freshly fetched value.
 */
export async function cachedFetch<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>
): Promise<T> {
  const { value } = await cachedFetchWithMeta(key, ttlSeconds, fetcher);
  return value;
}

/**
 * Standard browser/CDN Cache-Control + SAPA cache diagnostics headers.
 */
export function cacheHeaders(
  browserSec: number,
  swrSec: number,
  cacheStatus?: CacheStatus
): Record<string, string> {
  return {
    "Cache-Control": `public, max-age=${browserSec}, stale-while-revalidate=${swrSec}`,
    "X-SAPA-Cache": cacheStatus || "MISS",
  };
}
