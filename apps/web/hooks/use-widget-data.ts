'use client';

import { useMemo } from 'react';
import { useLiveTelemetry } from '@/hooks/use-live-telemetry';
import { useLiveTelemetryStore } from '@/stores/live-telemetry-store';
import { trpc } from '@/lib/trpc/client';
import type { WidgetBinding } from '@controlai-web/shared-types';

// ─── Public types ──────────────────────────────────────────────────────────────

/** A single resolved data point used by both chart series and table rows. */
export interface WidgetDataPoint {
  ts: number;       // Unix ms
  value: number;
  deviceKey: string;
  metric: string;
}

export interface UseWidgetDataOptions {
  orgId: string;
  /**
   * The Site id.
   *
   * ⚠️  Param skew: the telemetry router uses `siteId` for this value while
   * the dashboard/device routers use `siteGroupId`. They reference the SAME
   * `Site` row. This hook always passes it under `siteId` to telemetry calls.
   */
  siteId: string;
  bindings: WidgetBinding[];
  /** Optional history window. Defaults to the last hour when unset. */
  timeRange?: { start: string; end: string };
}

export interface UseWidgetDataResult {
  /** Merged, deduplicated, ascending-ts data points across all bindings. */
  series: WidgetDataPoint[];
  /** Alias of `series` — convenience for table widgets. */
  rows: WidgetDataPoint[];
  /** True while the history backfill query is in-flight (multi-binding only). */
  isLoading: boolean;
  /** True when no bindings are configured — widget is in unconfigured state. */
  isEmpty: boolean;
  /**
   * True when `telemetry.range` returned `{available: false}`, meaning
   * historical data is unprovisioned. Widgets should surface a warning banner
   * ("Live data only — history unavailable") rather than showing an empty chart.
   */
  historyUnavailable: boolean;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Unified data hook for dashboard widgets.
 *
 * **Single-binding path** (bindings.length === 1):
 *   Subscribes directly to `useLiveTelemetry(bindings[0].deviceKey)` and
 *   returns the rolling live series from the in-memory store. No HTTP query.
 *
 * **Multi-binding hybrid path** (bindings.length ≥ 2):
 *   1. Backfills history via `trpc.telemetry.range` — enabled once bindings
 *      are present. Passes the site id under `siteId` (NOT `siteGroupId`).
 *   2. Appends live points from `useLiveTelemetryStore` for each binding.
 *   3. Deduplicates by `ts + deviceKey`, sorts ascending.
 *
 * **No bindings** (bindings.length === 0): `isEmpty = true`; returns empty
 * arrays. No queries are issued. Widget should prompt the user to configure.
 *
 * **History unavailable**: when `telemetry.range` returns `{available: false}`,
 * `historyUnavailable` is set to `true`. Widgets display a warning banner but
 * still show live data from the store.
 *
 * ⚠️  Never fabricates data points.
 */
export function useWidgetData({
  orgId,
  siteId,
  bindings,
  timeRange,
}: UseWidgetDataOptions): UseWidgetDataResult {
  const isEmpty = bindings.length === 0;
  const isMulti = bindings.length >= 2;

  // Always call these hooks unconditionally (Rules of Hooks).
  // Single-binding live subscription — uses '' as a stable no-op key when
  // there are no bindings or we are in multi-binding mode.
  const firstDeviceKey = bindings[0]?.deviceKey ?? '';
  const liveSnapshot = useLiveTelemetry(firstDeviceKey);

  // Whole-store signals map — used by the multi-binding live-append path.
  // Every ingest replaces the Map reference, so this selector naturally
  // triggers re-computation when any signal changes.
  const liveSignals = useLiveTelemetryStore((s) => s.signals);

  // ── History backfill (multi-binding only) ──
  // Default to a 1-hour lookback when no explicit range is given.
  const defaultStart = useMemo(
    () => new Date(Date.now() - 3_600_000).toISOString(),
    // Intentionally computed once on mount — widgets can re-mount to refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const defaultEnd = useMemo(
    () => new Date().toISOString(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // ⚠️  Param skew: `siteId` here is passed to telemetry under its `siteId`
  // parameter. Dashboard/device calls use `siteGroupId` for the same value.
  const rangeQuery = trpc.telemetry.range.useQuery(
    {
      orgId,
      siteId, // same Site row — telemetry names it `siteId`
      start: timeRange?.start ?? defaultStart,
      end: timeRange?.end ?? defaultEnd,
    },
    { enabled: isMulti },
  );

  const historyUnavailable =
    isMulti && rangeQuery.data !== undefined && !rangeQuery.data.available;

  const isLoading = isMulti && rangeQuery.isLoading;

  // ── Resolved series ──
  const series = useMemo<WidgetDataPoint[]>(() => {
    if (isEmpty) return [];

    if (!isMulti) {
      // Single-binding: return live rolling series straight from the store.
      // `liveSnapshot.series` is the capped SignalValue[] for firstDeviceKey.
      return liveSnapshot.series.map((sv) => ({
        ts: sv.ts,
        value: sv.value,
        deviceKey: firstDeviceKey,
        metric: bindings[0]?.metric ?? '',
      }));
    }

    // Multi-binding hybrid: collect history rows then layer live points on top.
    const historyPoints: WidgetDataPoint[] = [];

    if (rangeQuery.data?.available) {
      for (const reading of rangeQuery.data.rows) {
        if (!reading.deviceKey) continue;
        const binding = bindings.find((b) => b.deviceKey === reading.deviceKey);
        if (!binding) continue;
        historyPoints.push({
          // `reading.ts` is an ISO string from the telemetry router.
          ts: new Date(reading.ts).getTime(),
          value: reading.value,
          deviceKey: reading.deviceKey,
          metric: binding.metric,
        });
      }
    }

    // Append live points from the store for every binding.
    const livePoints: WidgetDataPoint[] = [];
    for (const binding of bindings) {
      const signal = liveSignals.get(binding.deviceKey);
      if (!signal) continue;
      for (const sv of signal.series) {
        livePoints.push({
          ts: sv.ts,
          value: sv.value,
          deviceKey: binding.deviceKey,
          metric: binding.metric,
        });
      }
    }

    // Deduplicate by ts+deviceKey (live points take precedence), then sort.
    const seen = new Set<string>();
    const merged: WidgetDataPoint[] = [];
    // Process live points first so they win dedup over history points with the
    // same timestamp (the store has the freshest value).
    for (const pt of [...livePoints, ...historyPoints]) {
      const key = `${pt.ts}:${pt.deviceKey}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(pt);
      }
    }
    merged.sort((a, b) => a.ts - b.ts);
    return merged;
  }, [
    isEmpty,
    isMulti,
    liveSnapshot.series,
    firstDeviceKey,
    bindings,
    rangeQuery.data,
    liveSignals,
  ]);

  return {
    series,
    rows: series,
    isLoading,
    isEmpty,
    historyUnavailable,
  };
}
