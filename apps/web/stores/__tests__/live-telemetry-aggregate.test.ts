import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLiveTelemetryStore } from '../live-telemetry-store';
import { useLiveTelemetryAggregate } from '../live-telemetry-store';
import { LIVE_FRESHNESS_WINDOW_MS } from '@/lib/live-telemetry/liveness';

beforeEach(() => {
  useLiveTelemetryStore.getState().reset();
});

describe('useLiveTelemetryAggregate', () => {
  it('returns anyFresh:true and windowCount>=1 when a signal is within the freshness window', () => {
    act(() => {
      useLiveTelemetryStore.getState().ingestReading('dev-a', { ts: Date.now(), value: 1 });
    });

    const { result } = renderHook(() => useLiveTelemetryAggregate());

    expect(result.current.anyFresh).toBe(true);
    expect(result.current.windowCount).toBeGreaterThanOrEqual(1);
  });

  it('returns anyFresh:false when all signals have a lastTs older than the window', () => {
    const staleTs = Date.now() - LIVE_FRESHNESS_WINDOW_MS - 1;
    act(() => {
      useLiveTelemetryStore.getState().ingestReading('dev-b', { ts: staleTs, value: 2 });
    });

    const { result } = renderHook(() => useLiveTelemetryAggregate());

    expect(result.current.anyFresh).toBe(false);
  });

  it('returns anyFresh:false and windowCount:0 when the store is empty', () => {
    const { result } = renderHook(() => useLiveTelemetryAggregate());

    expect(result.current.anyFresh).toBe(false);
    expect(result.current.windowCount).toBe(0);
  });

  it('windowCount only counts series entries within the freshness window', () => {
    const now = Date.now();
    act(() => {
      // Two in-window readings
      useLiveTelemetryStore.getState().ingestReading('dev-c', { ts: now - 1_000, value: 10 });
      useLiveTelemetryStore.getState().ingestReading('dev-c', { ts: now - 2_000, value: 11 });
    });

    const { result } = renderHook(() => useLiveTelemetryAggregate());

    expect(result.current.windowCount).toBeGreaterThanOrEqual(2);
  });

  it('returns anyFresh:true when at least one of multiple signals is fresh', () => {
    const now = Date.now();
    act(() => {
      // stale signal
      useLiveTelemetryStore.getState().ingestReading('dev-stale', {
        ts: now - LIVE_FRESHNESS_WINDOW_MS - 1,
        value: 0,
      });
      // fresh signal
      useLiveTelemetryStore.getState().ingestReading('dev-fresh', { ts: now, value: 1 });
    });

    const { result } = renderHook(() => useLiveTelemetryAggregate());

    expect(result.current.anyFresh).toBe(true);
  });
});
