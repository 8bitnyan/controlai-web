'use client';

import { useEffect, useState } from 'react';
import { useLiveTelemetryStore, EMPTY_SERIES } from '@/stores/live-telemetry-store';
import type { SignalValue } from '@/stores/live-telemetry-store';
import { isFresh as isFreshSignal } from '@/lib/live-telemetry/liveness';

export interface LiveTelemetrySnapshot {
  latest: SignalValue | null;
  series: SignalValue[];
  lastTs: number;
  /** true when `Date.now() - lastTs <= LIVE_FRESHNESS_WINDOW_MS` */
  isFresh: boolean;
}

/**
 * Subscribes to the live-telemetry store for a single device and returns a
 * live snapshot.
 *
 * Uses a per-device zustand selector so this hook only re-renders when THIS
 * device's signal changes — unrelated traffic for other devices causes no
 * re-render. A 1 s interval drives freshness / "last Xs ago" age decay
 * without coupling it to store churn.
 *
 * Uses the stable EMPTY_SERIES constant (never inline `?? []` in a selector —
 * that creates a new array reference each render and triggers an infinite loop
 * in zustand's equality check).
 */
export function useLiveTelemetry(deviceKey: string): LiveTelemetrySnapshot {
  // Per-device selector: only re-renders when this device's LiveSignal object
  // is replaced. zustand v5 uses Object.is equality on the selected value, so
  // ingestReading for a different device (which builds a new Map but leaves
  // other signal objects untouched) does NOT trigger a re-render here.
  const signal = useLiveTelemetryStore((s) => s.signals.get(deviceKey));

  // Low-frequency tick (1 Hz) to recompute freshness / age without depending
  // on global store churn. Nodes with no recent telemetry drop from ~5 Hz to
  // ~1 Hz; nodes that receive new readings still update immediately via the
  // selector above.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  // Reference tick so the freshness computation re-runs every second even
  // without new store traffic. The value itself is unused.
  void tick;

  return {
    latest: signal?.latest ?? null,
    series: signal?.series ?? EMPTY_SERIES,
    lastTs: signal?.lastTs ?? 0,
    isFresh: signal !== undefined && isFreshSignal(signal.lastTs),
  };
}
