"use client";

interface ClientCacheEntry<T> {
  expiresAt: number;
  data: T;
}

const CLIENT_RAM_CACHE = new Map<string, ClientCacheEntry<unknown>>();
const STORAGE_PREFIX = "sapa_cache_v1:";

/**
 * Read a cached JSON payload from in-memory map or sessionStorage for instant back/tab switches.
 */
export function readClientCache<T>(key: string): T | null {
  const now = Date.now();
  const ram = CLIENT_RAM_CACHE.get(key);
  if (ram) {
    if (now < ram.expiresAt) {
      return ram.data as T;
    }
    CLIENT_RAM_CACHE.delete(key);
  }

  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ClientCacheEntry<T>;
    if (parsed && typeof parsed.expiresAt === "number" && now < parsed.expiresAt) {
      CLIENT_RAM_CACHE.set(key, parsed);
      return parsed.data;
    }
    window.sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`);
  } catch {
    // Storage may be unavailable in private browsing or quota-full
  }
  return null;
}

/**
 * Persist a JSON payload into client RAM and sessionStorage with a client TTL.
 */
export function writeClientCache<T>(key: string, data: T, ttlMs: number): void {
  const entry: ClientCacheEntry<T> = {
    data,
    expiresAt: Date.now() + ttlMs,
  };
  CLIENT_RAM_CACHE.set(key, entry);

  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(entry));
  } catch {
    // Ignore sessionStorage quota issues
  }
}
