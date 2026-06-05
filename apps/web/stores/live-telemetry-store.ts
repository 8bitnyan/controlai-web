'use client';

import { useMemo, useRef, useState, useEffect } from 'react';
import { create } from 'zustand';
import type { SignalValue } from '@/stores/canvas-store';
import type { SiteGroupInboundEvent } from '@controlai-web/shared-types';
import { LIVE_FRESHNESS_WINDOW_MS, isFresh } from '@/lib/live-telemetry/liveness';

export type { SignalValue };

const SERIES_CAP = 60;
const RAW_CAP = 500;

/** Throttle aggregate recomputation to match sensor-io-stream cadence (~5 Hz). */
const AGGREGATE_THROTTLE_MS = 200;

/** Stable empty reference — NEVER inline `?? []` in a selector (zustand infinite-loop). */
export const EMPTY_SERIES: SignalValue[] = [];

export interface LiveSignal {
  latest: SignalValue;
  series: SignalValue[];
  lastTs: number;
  unit?: string;
}

interface LiveTelemetryState {
  /** Keyed by deviceKey. */
  signals: Map<string, LiveSignal>;
  /** Rolling ring of raw broker events; newest at end, capped at RAW_CAP. */
  rawLog: SiteGroupInboundEvent[];

  ingestReading: (deviceKey: string, value: SignalValue, unit?: string) => void;
  ingestRaw: (event: SiteGroupInboundEvent) => void;
  reset: () => void;

  getLatest: (deviceKey: string) => SignalValue | undefined;
  getSeries: (deviceKey: string) => SignalValue[];
  getRawLog: () => SiteGroupInboundEvent[];
}

export const useLiveTelemetryStore = create<LiveTelemetryState>((set, get) => ({
  signals: new Map(),
  rawLog: [],

  ingestReading(deviceKey, value, unit) {
    const nowTs = Date.now();
    const signals = new Map(get().signals);
    const prev = signals.get(deviceKey);
    const prevSeries = prev?.series ?? EMPTY_SERIES;

    const series = [...prevSeries, value]
      .filter((s) => isFresh(s.ts, nowTs))
      .slice(-SERIES_CAP);

    signals.set(deviceKey, {
      latest: value,
      series,
      lastTs: value.ts,
      unit: unit ?? prev?.unit,
    });

    set({ signals });
  },

  ingestRaw(event) {
    const prev = get().rawLog;
    const rawLog = prev.length >= RAW_CAP ? [...prev.slice(-(RAW_CAP - 1)), event] : [...prev, event];
    set({ rawLog });
  },

  reset() {
    set({ signals: new Map(), rawLog: [] });
  },

  getLatest(deviceKey) {
    return get().signals.get(deviceKey)?.latest;
  },

  getSeries(deviceKey) {
    return get().signals.get(deviceKey)?.series ?? EMPTY_SERIES;
  },

  getRawLog() {
    return get().rawLog;
  },
}));

export interface LiveTelemetryAggregate {
  /** True when at least one signal has been seen within LIVE_FRESHNESS_WINDOW_MS. */
  anyFresh: boolean;
  /** Total count of series entries across all signals whose ts is within LIVE_FRESHNESS_WINDOW_MS. */
  windowCount: number;
}

function computeAggregate(signals: Map<string, LiveSignal>): LiveTelemetryAggregate {
  const now = Date.now();
  let anyFresh = false;
  let windowCount = 0;
  for (const signal of signals.values()) {
    if (isFresh(signal.lastTs, now)) anyFresh = true;
    for (const sv of signal.series) {
      if (isFresh(sv.ts, now)) windowCount++;
    }
  }
  return { anyFresh, windowCount };
}

/**
 * Returns aggregate freshness stats across all live signals. Safe against
 * zustand's infinite-re-render trap: the returned object identity only changes
 * when the primitive `anyFresh` or `windowCount` values change, via a
 * throttled subscribe pattern (identical to `useLiveTelemetry`).
 */
export function useLiveTelemetryAggregate(): LiveTelemetryAggregate {
  const [, setTick] = useState(0);
  const throttleRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let pending = false;
    const unsub = useLiveTelemetryStore.subscribe(() => {
      if (pending) return;
      pending = true;
      throttleRef.current = setTimeout(() => {
        pending = false;
        throttleRef.current = null;
        setTick((t) => t + 1);
      }, AGGREGATE_THROTTLE_MS);
    });
    return () => {
      unsub();
      if (throttleRef.current) {
        clearTimeout(throttleRef.current);
        throttleRef.current = null;
      }
    };
  }, []);

  const signals = useLiveTelemetryStore.getState().signals;
  const { anyFresh, windowCount } = computeAggregate(signals);

  // useMemo keyed on primitives so the returned object reference is stable
  // across renders when values have not changed.
  return useMemo(
    () => ({ anyFresh, windowCount }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [anyFresh, windowCount],
  );
}
