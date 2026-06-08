/**
 * Tests for useWidgetData — task 7-4-widget-data.
 *
 * Strategy:
 *   - Mock `@/lib/trpc/client` so that `trpc.telemetry.range.useQuery` is a
 *     controllable vi.fn() (no React-Query provider needed).
 *   - Use the real `useLiveTelemetryStore` and inject readings via
 *     `ingestReading` (mirrors the pattern in use-live-telemetry.test.ts).
 *   - Assert on the resolved `series` / `rows` / state flags.
 *   - Assert that no fabricated points appear in any path.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

// ─── Mocks (hoisted) ──────────────────────────────────────────────────────────

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    telemetry: {
      range: {
        useQuery: vi.fn(() => ({ data: undefined, isLoading: false })),
      },
    },
  },
}));

// ─── Imports (after mocks) ────────────────────────────────────────────────────

import { trpc } from '@/lib/trpc/client';
import { useLiveTelemetryStore } from '@/stores/live-telemetry-store';
import { useWidgetData } from '../use-widget-data';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const rangeUseQuery = trpc.telemetry.range.useQuery as Mock;

/** Default options that satisfy the hook's required fields. */
function baseOptions(overrides: Partial<Parameters<typeof useWidgetData>[0]> = {}) {
  return {
    orgId: 'org-1',
    siteId: 'site-1',
    bindings: [],
    ...overrides,
  };
}

// ─── Setup / teardown ─────────────────────────────────────────────────────────

beforeEach(() => {
  useLiveTelemetryStore.getState().reset();
  // Reset range mock to idle default before each test.
  rangeUseQuery.mockReturnValue({ data: undefined, isLoading: false });
});

afterEach(() => {
  vi.clearAllMocks();
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('useWidgetData — no bindings', () => {
  it('returns isEmpty=true and empty series when no bindings are configured', () => {
    const { result } = renderHook(() => useWidgetData(baseOptions()));
    expect(result.current.isEmpty).toBe(true);
    expect(result.current.series).toHaveLength(0);
    expect(result.current.rows).toHaveLength(0);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.historyUnavailable).toBe(false);
  });

  it('issues NO range query when there are no bindings', () => {
    renderHook(() => useWidgetData(baseOptions()));
    // useQuery is still called (rules of hooks) but with enabled:false
    const call = rangeUseQuery.mock.calls[0];
    expect(call).toBeDefined();
    expect(call![1]).toMatchObject({ enabled: false });
  });
});

describe('useWidgetData — single-binding path (live only)', () => {
  const binding = { deviceKey: 'dev-A', metric: 'temperature' };

  it('surfaces an empty series when the store has no data yet', () => {
    const { result } = renderHook(() =>
      useWidgetData(baseOptions({ bindings: [binding] })),
    );
    expect(result.current.isEmpty).toBe(false);
    expect(result.current.series).toHaveLength(0);
    expect(result.current.isLoading).toBe(false);
  });

  it('surfaces the live series from useLiveTelemetry after readings are ingested', () => {
    const { result } = renderHook(() =>
      useWidgetData(baseOptions({ bindings: [binding] })),
    );

    const t1 = Date.now();
    const t2 = t1 + 1000;

    act(() => {
      useLiveTelemetryStore.getState().ingestReading('dev-A', { ts: t1, value: 10 });
      useLiveTelemetryStore.getState().ingestReading('dev-A', { ts: t2, value: 20 });
    });

    expect(result.current.series).toHaveLength(2);
    expect(result.current.series[0]).toMatchObject({
      ts: t1,
      value: 10,
      deviceKey: 'dev-A',
      metric: 'temperature',
    });
    expect(result.current.series[1]).toMatchObject({
      ts: t2,
      value: 20,
      deviceKey: 'dev-A',
      metric: 'temperature',
    });
  });

  it('does NOT issue a range query for single-binding (enabled: false)', () => {
    renderHook(() => useWidgetData(baseOptions({ bindings: [binding] })));
    const call = rangeUseQuery.mock.calls[0];
    expect(call).toBeDefined();
    // isMulti is false for single binding → enabled: false
    expect(call![1]).toMatchObject({ enabled: false });
  });

  it('contains NO fabricated points — only values matching what was ingested', () => {
    const { result } = renderHook(() =>
      useWidgetData(baseOptions({ bindings: [binding] })),
    );

    const knownValue = 42.7;
    act(() => {
      useLiveTelemetryStore
        .getState()
        .ingestReading('dev-A', { ts: Date.now(), value: knownValue });
    });

    for (const pt of result.current.series) {
      expect(pt.value).toBe(knownValue);
    }
  });
});

describe('useWidgetData — multi-binding hybrid path', () => {
  const bindings = [
    { deviceKey: 'dev-A', metric: 'temperature' },
    { deviceKey: 'dev-B', metric: 'humidity' },
  ];

  it('merges range history rows into the series', () => {
    const t1 = Date.now() - 5000;
    const t2 = Date.now() - 3000;

    rangeUseQuery.mockReturnValue({
      data: {
        available: true,
        rows: [
          { deviceKey: 'dev-A', value: 30, ts: new Date(t1).toISOString() },
          { deviceKey: 'dev-B', value: 55, ts: new Date(t2).toISOString() },
        ],
      },
      isLoading: false,
    });

    const { result } = renderHook(() =>
      useWidgetData(baseOptions({ bindings })),
    );

    expect(result.current.series).toHaveLength(2);
    expect(result.current.series[0]).toMatchObject({
      ts: t1,
      value: 30,
      deviceKey: 'dev-A',
      metric: 'temperature',
    });
    expect(result.current.series[1]).toMatchObject({
      ts: t2,
      value: 55,
      deviceKey: 'dev-B',
      metric: 'humidity',
    });
  });

  it('appends live store points and deduplicates by ts+deviceKey', () => {
    const tHistory = Date.now() - 5000;
    const tLive = Date.now();
    // tHistory will appear in both history and live — should appear only once.
    const tDuplicate = tHistory;

    rangeUseQuery.mockReturnValue({
      data: {
        available: true,
        rows: [
          { deviceKey: 'dev-A', value: 10, ts: new Date(tHistory).toISOString() },
          // Duplicate: same ts+deviceKey as a live point we'll inject below.
          { deviceKey: 'dev-A', value: 99, ts: new Date(tDuplicate).toISOString() },
        ],
      },
      isLoading: false,
    });

    const { result } = renderHook(() =>
      useWidgetData(baseOptions({ bindings })),
    );

    // Inject a live reading with the SAME ts as the history duplicate above.
    // The live value (77) should win because live takes precedence in dedup.
    act(() => {
      useLiveTelemetryStore
        .getState()
        .ingestReading('dev-A', { ts: tDuplicate, value: 77 });
      useLiveTelemetryStore
        .getState()
        .ingestReading('dev-A', { ts: tLive, value: 25 });
    });

    const devAPoints = result.current.series.filter((p) => p.deviceKey === 'dev-A');

    // tDuplicate should appear exactly once (no double-counting).
    const duplicatePts = devAPoints.filter((p) => p.ts === tDuplicate);
    expect(duplicatePts).toHaveLength(1);
    // Live value (77) takes precedence over history value (99).
    expect(duplicatePts[0]).toBeDefined();
    expect(duplicatePts[0]!.value).toBe(77);

    // tLive should also be present.
    const livePts = devAPoints.filter((p) => p.ts === tLive);
    expect(livePts).toHaveLength(1);
    expect(livePts[0]).toBeDefined();
    expect(livePts[0]!.value).toBe(25);
  });

  it('returns historyUnavailable=true when range returns available:false', () => {
    rangeUseQuery.mockReturnValue({
      data: { available: false, reason: 'unprovisioned', rows: [] },
      isLoading: false,
    });

    const { result } = renderHook(() =>
      useWidgetData(baseOptions({ bindings })),
    );

    expect(result.current.historyUnavailable).toBe(true);
    // Series may still contain live data — just no history.
    expect(result.current.isEmpty).toBe(false);
  });

  it('reflects isLoading while the range query is in-flight', () => {
    rangeUseQuery.mockReturnValue({ data: undefined, isLoading: true });

    const { result } = renderHook(() =>
      useWidgetData(baseOptions({ bindings })),
    );

    expect(result.current.isLoading).toBe(true);
  });

  it('issues range query with siteId (not siteGroupId) — param skew guard', () => {
    renderHook(() =>
      useWidgetData(baseOptions({ bindings, siteId: 'site-xyz' })),
    );
    const firstCall = rangeUseQuery.mock.calls[0];
    expect(firstCall).toBeDefined();
    const [queryInput] = firstCall!;
    // Must pass `siteId` — NOT `siteGroupId` — to telemetry calls.
    expect(queryInput).toHaveProperty('siteId', 'site-xyz');
    expect(queryInput).not.toHaveProperty('siteGroupId');
  });

  it('contains NO fabricated points — series values match injected + history data only', () => {
    const knownHistoryValue = 44;
    const knownLiveValue = 88;
    const tHistory = Date.now() - 4000;
    const tLive = Date.now();

    rangeUseQuery.mockReturnValue({
      data: {
        available: true,
        rows: [
          {
            deviceKey: 'dev-A',
            value: knownHistoryValue,
            ts: new Date(tHistory).toISOString(),
          },
        ],
      },
      isLoading: false,
    });

    const { result } = renderHook(() =>
      useWidgetData(baseOptions({ bindings })),
    );

    act(() => {
      useLiveTelemetryStore
        .getState()
        .ingestReading('dev-B', { ts: tLive, value: knownLiveValue });
    });

    const allowedValues = new Set([knownHistoryValue, knownLiveValue]);
    for (const pt of result.current.series) {
      expect(allowedValues.has(pt.value)).toBe(true);
    }
  });

  it('series is sorted ascending by ts', () => {
    const t1 = Date.now() - 5000;
    const t2 = Date.now() - 2000;
    const t3 = Date.now();

    rangeUseQuery.mockReturnValue({
      data: {
        available: true,
        rows: [
          { deviceKey: 'dev-A', value: 1, ts: new Date(t2).toISOString() },
          { deviceKey: 'dev-B', value: 2, ts: new Date(t1).toISOString() },
        ],
      },
      isLoading: false,
    });

    const { result } = renderHook(() =>
      useWidgetData(baseOptions({ bindings })),
    );

    act(() => {
      useLiveTelemetryStore
        .getState()
        .ingestReading('dev-A', { ts: t3, value: 3 });
    });

    const tsList = result.current.series.map((p) => p.ts);
    expect(tsList).toEqual([...tsList].sort((a, b) => a - b));
  });
});
