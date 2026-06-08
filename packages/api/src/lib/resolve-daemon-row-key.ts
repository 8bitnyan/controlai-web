/**
 * Resolves a daemon TSDB row's composite key to a canonical Prisma deviceKey.
 *
 * Daemon rows can be keyed in two distinct ways:
 *   - Simulated devices:  `sensorId` == canvasNodeId (UUID), deviceKey == gateway realUuid (`gw-*`)
 *   - Real (board) devices: `deviceKey` == `<hwid>:<channel>` OR bare `<hwid>` (hex),
 *                            `sensorId` may also be the composite `<hwid>:<channel>` form
 *
 * This mirrors the logic in `apps/web/hooks/use-site-telemetry.ts` `resolveDeviceKey`
 * so the two paths stay in sync.
 *
 * Resolution order:
 *   1. Exact byNode match on sensorId  (sim: sensorId IS the canvasNodeId)
 *   2. Exact byUuid match on sensorId  (back-compat: bare-hwid sensorId from older daemon)
 *   3. Composite split on sensorId     (board: `<hwid>:<channel>` → match bare hwid via byUuid)
 *   4. Exact byUuid match on deviceKey (back-compat: bare-hwid deviceKey from older daemon)
 *   5. Composite split on deviceKey    (board: `<hwid>:<channel>` → match bare hwid via byUuid)
 *   6. No match → return null (caller passes row through unchanged)
 *
 * When a composite key is matched, the channel suffix (`split(':').slice(1).join(':')`)
 * is returned as `resolvedSensorId` so multiple channels per board stay distinct.
 */

export interface DaemonRowResolution {
  /** The canonical Prisma deviceKey to use for this row. */
  deviceKey: string;
  /**
   * The sensorId to attach to the remapped row.
   * - Sim path: undefined (canvasNodeId should not be forwarded as sensorId)
   * - Real board composite path: the channel suffix (e.g. `'0'` from `'2E0042...:0'`)
   * - Real board bare path: the original sensorId/deviceKey if present
   */
  resolvedSensorId: string | undefined;
}

/**
 * Attempt to resolve a daemon row's keys to a canonical Prisma deviceKey.
 *
 * @param sensorId  - row.sensorId (may be undefined)
 * @param deviceKey - row.deviceKey (may be undefined)
 * @param byNode    - Map<canvasNodeId, prismaDeviceKey>
 * @param byUuid    - Map<realUuid, prismaDeviceKey>  (bare hex hwid as key)
 * @returns Resolution if matched, null if not matched (caller passes row through)
 */
export function resolveDaemonRowKey(
  sensorId: string | undefined,
  deviceKey: string | undefined,
  byNode: ReadonlyMap<string, string>,
  byUuid: ReadonlyMap<string, string>,
): DaemonRowResolution | null {
  // 1. Exact byNode match on sensorId (simulated: sensorId == canvasNodeId)
  if (sensorId && byNode.has(sensorId)) {
    return { deviceKey: byNode.get(sensorId)!, resolvedSensorId: undefined };
  }

  // 2. Exact byUuid match on sensorId (back-compat: older daemon emits bare hwid as sensorId)
  if (sensorId && byUuid.has(sensorId)) {
    return { deviceKey: byUuid.get(sensorId)!, resolvedSensorId: sensorId };
  }

  // 3. Composite split on sensorId (board: `<hwid>:<channel>`)
  if (sensorId && sensorId.includes(':')) {
    const colonIdx = sensorId.indexOf(':');
    const hwid = sensorId.slice(0, colonIdx);
    const channel = sensorId.slice(colonIdx + 1);
    if (hwid && byUuid.has(hwid)) {
      return { deviceKey: byUuid.get(hwid)!, resolvedSensorId: channel };
    }
  }

  // 4. Exact byUuid match on deviceKey (back-compat: bare-hwid deviceKey)
  if (deviceKey && byUuid.has(deviceKey)) {
    return { deviceKey: byUuid.get(deviceKey)!, resolvedSensorId: sensorId };
  }

  // 5. Composite split on deviceKey (board: `<hwid>:<channel>`)
  if (deviceKey && deviceKey.includes(':')) {
    const colonIdx = deviceKey.indexOf(':');
    const hwid = deviceKey.slice(0, colonIdx);
    const channel = deviceKey.slice(colonIdx + 1);
    if (hwid && byUuid.has(hwid)) {
      return { deviceKey: byUuid.get(hwid)!, resolvedSensorId: channel };
    }
  }

  return null;
}
