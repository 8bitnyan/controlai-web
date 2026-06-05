import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLiveTelemetryStore } from '../../stores/live-telemetry-store';
import { useLiveTelemetry } from '../use-live-telemetry';
import { LIVE_FRESHNESS_WINDOW_MS } from '../../lib/live-telemetry/liveness';

beforeEach(() => {
  vi.useFakeTimers();
  useLiveTelemetryStore.getState().reset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useLiveTelemetry', () => {
  it('returns empty snapshot for unknown deviceKey', () => {
    const { result } = renderHook(() => useLiveTelemetry('dev-A'));
    expect(result.current.latest).toBeNull();
    expect(result.current.lastTs).toBe(0);
    expect(result.current.isFresh).toBe(false);
  });

  it('reflects reading for its own deviceKey', () => {
    const { result } = renderHook(() => useLiveTelemetry('dev-A'));
    const sv = { ts: Date.now(), value: 42 };
    act(() => {
      useLiveTelemetryStore.getState().ingestReading('dev-A', sv);
    });
    expect(result.current.latest).toEqual(sv);
    expect(result.current.lastTs).toBe(sv.ts);
    expect(result.current.isFresh).toBe(true);
  });

  it('does NOT re-render for a different device reading', () => {
    let renderCount = 0;
    const { result } = renderHook(() => {
      renderCount++;
      return useLiveTelemetry('dev-A');
    });
    const initialRenders = renderCount;

    // Ingest a reading for dev-B — should not trigger re-render for dev-A
    act(() => {
      useLiveTelemetryStore.getState().ingestReading('dev-B', { ts: Date.now(), value: 99 });
    });

    // dev-A result should be unchanged (still empty) and no extra render
    expect(result.current.latest).toBeNull();
    expect(renderCount).toBe(initialRenders);
  });

  it('isFresh flips to false after LIVE_FRESHNESS_WINDOW_MS without new traffic', () => {
    const now = Date.now();
    vi.setSystemTime(now);

    const { result } = renderHook(() => useLiveTelemetry('dev-A'));
    act(() => {
      useLiveTelemetryStore.getState().ingestReading('dev-A', { ts: now, value: 1 });
    });
    expect(result.current.isFresh).toBe(true);

    // Advance time past the freshness window and tick the 1s interval
    act(() => {
      vi.advanceTimersByTime(LIVE_FRESHNESS_WINDOW_MS + 2000);
    });
    expect(result.current.isFresh).toBe(false);
  });

  it('empty-string deviceKey returns empty snapshot safely', () => {
    const { result } = renderHook(() => useLiveTelemetry(''));
    expect(result.current.latest).toBeNull();
    expect(result.current.isFresh).toBe(false);
  });
});
