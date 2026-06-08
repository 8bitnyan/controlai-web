/**
 * In-memory last-value cache: per pool, one entry per publisher identity (clientId or topic).
 * Used to hydrate freshly-connected SSE clients with the latest known readings so they do
 * not have to wait up to a full publish cycle to become "live".
 */

interface CacheEntry {
  message: string;
  ts: number;
}

const cache = new Map<string, Map<string, CacheEntry>>();

const MAX_IDENTITIES_PER_POOL = 1000;

function identityFor(parsed: Record<string, unknown>): string {
  if (typeof parsed.clientId === 'string' && parsed.clientId.length > 0) {
    return parsed.clientId;
  }
  if (typeof parsed.topic === 'string' && parsed.topic.length > 0) {
    return parsed.topic;
  }
  return 'unknown';
}

function tsFor(parsed: Record<string, unknown>): number {
  if (typeof parsed.ts === 'number' && !Number.isNaN(parsed.ts)) return parsed.ts;
  if (typeof parsed.timestamp === 'string') {
    const parsed_ = Date.parse(parsed.timestamp);
    if (!Number.isNaN(parsed_)) return parsed_;
  }
  return Date.now();
}

export function recordLast(poolId: string, message: string): void {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(message) as Record<string, unknown>;
  } catch {
    return; // unparseable — skip
  }

  const identity = identityFor(parsed);
  const ts = tsFor(parsed);

  let pool = cache.get(poolId);
  if (!pool) {
    pool = new Map();
    cache.set(poolId, pool);
  }

  // Evict oldest entry when at capacity (before inserting new identity)
  if (!pool.has(identity) && pool.size >= MAX_IDENTITIES_PER_POOL) {
    let oldestKey = '';
    let oldestTs = Infinity;
    for (const [key, entry] of pool) {
      if (entry.ts < oldestTs) {
        oldestTs = entry.ts;
        oldestKey = key;
      }
    }
    if (oldestKey) pool.delete(oldestKey);
  }

  pool.set(identity, { message, ts });
}

export function getRecent(poolId: string, maxAgeMs: number, now: number = Date.now()): string[] {
  const pool = cache.get(poolId);
  if (!pool) return [];

  const cutoff = now - maxAgeMs;
  const entries: CacheEntry[] = [];

  for (const entry of pool.values()) {
    if (entry.ts >= cutoff) {
      entries.push(entry);
    }
  }

  entries.sort((a, b) => a.ts - b.ts);
  return entries.map((e) => e.message);
}

export function clearLastValueCache(): void {
  cache.clear();
}
