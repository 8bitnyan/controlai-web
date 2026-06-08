import type { PrismaClient } from '@controlai-web/db';
import { DeviceType } from './schema';
import { listDeviceTypesFromCode } from './code-registry';

const runtimeRegistry = new Map<string, DeviceType>();

export function injectImplicitPipelinePorts(manifest: DeviceType): DeviceType {
  if (manifest.ports.length > 0) return manifest;
  const byCategory: Partial<Record<DeviceType['category'], DeviceType['ports']>> = {
    ingest: [
      { id: '_mqtt_in', direction: 'in', portType: 'mqtt-topic', maxCount: 1, provides: [], accepts: ['mqtt-stream'] },
      { id: '_metric_out', direction: 'out', portType: 'mqtt-topic', maxCount: 1, provides: ['metric-stream'], accepts: [] },
    ],
    tsdb: [
      { id: '_metric_in', direction: 'in', portType: 'mqtt-topic', maxCount: 1, provides: [], accepts: ['metric-stream'] },
      { id: '_metric_out', direction: 'out', portType: 'mqtt-topic', maxCount: 1, provides: ['metric-stream'], accepts: [] },
    ],
    monitoring: [{ id: '_metric_in', direction: 'in', portType: 'mqtt-topic', maxCount: 1, provides: [], accepts: ['metric-stream'] }],
    sensor: [{ id: '_sensor_out', direction: 'out', portType: 'rs485-bus', maxCount: 1, provides: ['rs485-uplink'], accepts: [] }],
  };
  const implicitPorts = byCategory[manifest.category];
  return implicitPorts ? { ...manifest, ports: implicitPorts } : manifest;
}

export async function hydrateRegistryFromDb(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.deviceType.findMany({
    where: { deletedAt: null },
    include: { versions: true },
  });
  runtimeRegistry.clear();
  for (const row of rows) {
    const active = row.versions.find((version: { version: string }) => version.version === row.currentVersion);
    if (!active) continue;
    runtimeRegistry.set(row.id, injectImplicitPipelinePorts(active.manifest as DeviceType));
  }
}

export function getDeviceType(deviceTypeId: string): DeviceType | undefined { return runtimeRegistry.get(deviceTypeId); }
export function listDeviceTypes({ category }: { category?: DeviceType['category'] } = {}): DeviceType[] {
  const all = Array.from(runtimeRegistry.values());
  return category ? all.filter((m) => m.category === category) : all;
}
export function assertKnownDeviceType(deviceTypeId: string): void {
  if (!runtimeRegistry.has(deviceTypeId)) {
    const error = new Error(`Unknown device type: ${deviceTypeId}`) as Error & { code?: string };
    error.code = 'UNKNOWN_DEVICE_TYPE';
    throw error;
  }
}
export function clearRuntimeRegistry(): void { runtimeRegistry.clear(); }
export function registerRuntimeDeviceType(manifest: DeviceType): void {
  runtimeRegistry.set(manifest.id, injectImplicitPipelinePorts(manifest));
}

export function seedRuntimeFromCode(): void {
  runtimeRegistry.clear();
  for (const manifest of listDeviceTypesFromCode()) {
    registerRuntimeDeviceType(manifest);
  }
}

seedRuntimeFromCode();
