import { describe, expect, it } from 'vitest';
import {
  LIVE_FRESHNESS_WINDOW_MS,
  isFresh,
  freshnessToColor,
  freshnessToStatus,
} from '../liveness';

describe('isFresh', () => {
  it('returns true when lastTs is exactly at the window boundary (inclusive)', () => {
    const now = Date.now();
    expect(isFresh(now - LIVE_FRESHNESS_WINDOW_MS, now)).toBe(true);
  });

  it('returns false when lastTs is one millisecond beyond the window', () => {
    const now = Date.now();
    expect(isFresh(now - LIVE_FRESHNESS_WINDOW_MS - 1, now)).toBe(false);
  });

  it('returns true for a very recent ts', () => {
    const now = Date.now();
    expect(isFresh(now - 1_000, now)).toBe(true);
  });

  it('returns false for a ts well outside the window', () => {
    const now = Date.now();
    expect(isFresh(now - 60_000, now)).toBe(false);
  });
});

describe('freshnessToColor', () => {
  it('returns bg-green-500 when fresh', () => {
    expect(freshnessToColor(true)).toBe('bg-green-500');
  });

  it('returns bg-gray-400 when stale', () => {
    expect(freshnessToColor(false)).toBe('bg-gray-400');
  });
});

describe('freshnessToStatus', () => {
  it('returns HEALTHY when fresh', () => {
    expect(freshnessToStatus(true)).toBe('HEALTHY');
  });

  it('returns UNKNOWN when stale', () => {
    expect(freshnessToStatus(false)).toBe('UNKNOWN');
  });
});
