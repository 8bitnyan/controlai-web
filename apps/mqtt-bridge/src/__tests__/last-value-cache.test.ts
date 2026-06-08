import { describe, it, expect, beforeEach } from 'vitest';
import { recordLast, getRecent, clearLastValueCache } from '../last-value-cache';

beforeEach(() => {
  clearLastValueCache();
});

describe('recordLast', () => {
  it('keeps only the latest message per clientId', () => {
    const now = Date.now();
    const msg1 = JSON.stringify({ clientId: 'c1', ts: now - 5000 });
    const msg2 = JSON.stringify({ clientId: 'c1', ts: now - 1000 });
    recordLast('pool-a', msg1);
    recordLast('pool-a', msg2);
    const recent = getRecent('pool-a', 999_999);
    expect(recent).toHaveLength(1);
    expect(recent[0]).toBe(msg2);
  });

  it('uses topic as identity when clientId is absent', () => {
    const msg = JSON.stringify({ topic: 'ns/gw/cmd/NDATA', ts: Date.now() - 1000 });
    recordLast('pool-b', msg);
    const recent = getRecent('pool-b', 999_999);
    expect(recent).toHaveLength(1);
    expect(recent[0]).toBe(msg);
  });

  it('keeps separate entries for different identities', () => {
    const now = Date.now();
    recordLast('pool-c', JSON.stringify({ clientId: 'c1', ts: now - 2000 }));
    recordLast('pool-c', JSON.stringify({ clientId: 'c2', ts: now - 1000 }));
    expect(getRecent('pool-c', 999_999)).toHaveLength(2);
  });

  it('does not throw on unparseable input', () => {
    expect(() => recordLast('pool-d', 'not-json')).not.toThrow();
    expect(getRecent('pool-d', 999_999)).toHaveLength(0);
  });
});

describe('getRecent', () => {
  it('filters by maxAge', () => {
    const now = Date.now();
    recordLast('pool-e', JSON.stringify({ clientId: 'old', ts: now - 90_000 }));
    recordLast('pool-e', JSON.stringify({ clientId: 'fresh', ts: now - 10_000 }));
    const recent = getRecent('pool-e', 60_000, now);
    expect(recent).toHaveLength(1);
    const parsed = JSON.parse(recent[0]) as { clientId: string };
    expect(parsed.clientId).toBe('fresh');
  });

  it('returns messages sorted ascending by ts (oldest first)', () => {
    const now = Date.now();
    recordLast('pool-f', JSON.stringify({ clientId: 'b', ts: now - 20_000 }));
    recordLast('pool-f', JSON.stringify({ clientId: 'a', ts: now - 40_000 }));
    const recent = getRecent('pool-f', 60_000, now);
    expect(recent).toHaveLength(2);
    const [first, second] = recent.map((m) => (JSON.parse(m) as { clientId: string }).clientId);
    expect(first).toBe('a');
    expect(second).toBe('b');
  });

  it('returns empty array for unknown pool', () => {
    expect(getRecent('no-such-pool', 60_000)).toEqual([]);
  });
});

describe('bound at 1000 identities', () => {
  it('evicts the oldest entry when pool exceeds 1000 identities', () => {
    const now = Date.now();
    // Fill 1000 entries with ascending ts values
    for (let i = 0; i < 1000; i++) {
      recordLast('pool-g', JSON.stringify({ clientId: `c${i}`, ts: now + i }));
    }
    expect(getRecent('pool-g', 999_999)).toHaveLength(1000);

    // Insert one more — should evict clientId 'c0' (lowest ts)
    recordLast('pool-g', JSON.stringify({ clientId: 'c-new', ts: now + 2000 }));
    const recent = getRecent('pool-g', 999_999);
    expect(recent).toHaveLength(1000);
    const ids = recent.map((m) => (JSON.parse(m) as { clientId: string }).clientId);
    expect(ids).not.toContain('c0');
    expect(ids).toContain('c-new');
  });
});
