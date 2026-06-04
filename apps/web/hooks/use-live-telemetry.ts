'use client';

import { useEffect, useRef, useState } from 'react';
import { useLiveTelemetryStore, EMPTY_SERIES } from '@/stores/live-telemetry-store';
import type { SignalValue } from '@/stores/live-telemetry-store';

const FRESHNESS_WINDOW_MS = 30_000;
/** Throttle store-driven re-renders to ~5 Hz (matching sensor-io-stream). */
const THROTTLE_MS = 200;

export interface LiveTelemetrySnapshot {
  latest: SignalValue | null;
  series: SignalValue[];
  lastTs: number;
  /** true when `Date.now() - lastTs <= 30 s` */
  isFresh: boolean;
}

/**
 * Subscribes to the live-telemetry store for a single device and returns a
 * snapshot throttled to ~5 Hz.
 *
 * Uses a stable EMPTY_SERIES constant (never inline `?? []` in a selector —
 * that creates a new array reference each render and triggers an infinite loop
 * in zustand's equality check).
 */
export function useLiveTelemetry(deviceKey: string): LiveTelemetrySnapshot {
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
      }, THROTTLE_MS);
    });

    return () => {
      unsub();
      if (throttleRef.current) {
        clearTimeout(throttleRef.current);
        throttleRef.current = null;
      }
    };
  }, [deviceKey]);

  const signal = useLiveTelemetryStore.getState().signals.get(deviceKey);
  const now = Date.now();

  return {
    latest: signal?.latest ?? null,
    series: signal?.series ?? EMPTY_SERIES,
    lastTs: signal?.lastTs ?? 0,
    isFresh: signal !== undefined && now - signal.lastTs <= FRESHNESS_WINDOW_MS,
  };
}
