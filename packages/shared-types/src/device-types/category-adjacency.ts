import type { DeviceType } from './schema';

export type DeviceCategory = DeviceType['category'];

/**
 * Canvas pipeline adjacency: a connection is permitted only when the target's
 * category is reachable from the source's category in one hop.
 *
 *   sensor → gateway → broker → ingest → tsdb → monitoring
 *
 * Because all sensor↔gateway links are RS485 and the gateway↔ingest signal
 * format is uniform regardless of transport, connection legality is governed by
 * category adjacency alone (plus direction + capacity). Per-port protocol/tag
 * matching is intentionally NOT used.
 */
export const CATEGORY_ADJACENCY: Readonly<Record<DeviceCategory, readonly DeviceCategory[]>> = {
  sensor: ['gateway'],
  gateway: ['broker'],
  broker: ['ingest'],
  ingest: ['tsdb'],
  tsdb: ['monitoring'],
  monitoring: [],
};

/** True when `target` is a valid one-hop downstream category from `source`. */
export function isAdjacentCategory(source: DeviceCategory, target: DeviceCategory): boolean {
  return CATEGORY_ADJACENCY[source]?.includes(target) ?? false;
}
