/** Shared liveness constants and helpers for live-telemetry pipelines. */

/** Signals seen within this window are considered fresh. */
export const LIVE_FRESHNESS_WINDOW_MS = 30_000;

/**
 * Returns true when `lastTs` falls within the freshness window relative to
 * `now`. The boundary is inclusive: exactly at the window edge is still fresh.
 */
export function isFresh(lastTs: number, now: number = Date.now()): boolean {
  return now - lastTs <= LIVE_FRESHNESS_WINDOW_MS;
}

/**
 * Maps freshness to the Tailwind background class used on device pills.
 * Mirrors the `fillClass` logic in `floor-plan-device-node.tsx`.
 */
export function freshnessToColor(fresh: boolean): string {
  return fresh ? 'bg-green-500' : 'bg-gray-400';
}

/**
 * Maps freshness to the NodeStatus string used by StatusDot / toNodeStatus.
 * Mirrors `toNodeStatus` in `floor-plan-device-node.tsx`.
 */
export function freshnessToStatus(fresh: boolean): 'HEALTHY' | 'UNKNOWN' {
  return fresh ? 'HEALTHY' : 'UNKNOWN';
}
