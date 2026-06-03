import { getDeviceType } from './runtime-registry';

/**
 * Device-type categories considered "infrastructure" in the canvas pipeline.
 * These nodes are not sensor-like and are excluded from gateway sensor membership.
 * Single source of truth consumed by both Apply and the simulator.
 */
export const INFRA_CATEGORIES: ReadonlySet<string> = new Set([
  'broker',
  'ingest',
  'tsdb',
  'monitoring',
]);

/**
 * Returns true when the device type's category is an infrastructure category
 * (broker, ingest, tsdb, monitoring). Returns false for unknown/missing types.
 */
export function isInfraDeviceType(deviceTypeId: string | null | undefined): boolean {
  if (!deviceTypeId) return false;
  const m = getDeviceType(deviceTypeId);
  return !!m && INFRA_CATEGORIES.has(m.category);
}

/**
 * Returns true when the device type has a registered manifest, is NOT a gateway,
 * and is NOT an infra type. In other words: it is a "sensor-like" leaf node
 * eligible for gateway sensor membership.
 */
export function isSensorlikeDeviceType(deviceTypeId: string | null | undefined): boolean {
  if (!deviceTypeId) return false;
  const m = getDeviceType(deviceTypeId);
  if (!m) return false;
  return m.category !== 'gateway' && !INFRA_CATEGORIES.has(m.category);
}
