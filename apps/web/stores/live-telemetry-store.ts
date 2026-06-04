'use client';

import { create } from 'zustand';
import type { SignalValue } from '@/stores/canvas-store';
import type { SiteGroupInboundEvent } from '@controlai-web/shared-types';

export type { SignalValue };

const SERIES_WINDOW_MS = 30_000;
const SERIES_CAP = 60;
const RAW_CAP = 500;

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
      .filter((s) => nowTs - s.ts <= SERIES_WINDOW_MS)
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
