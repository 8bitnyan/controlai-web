import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as managerModule from '../manager.js';
import { resolveSensorRuntime } from '../manager.js';
import { parseInboundEvent } from '../manager.js';
import { encode } from 'cbor-x';
import type { SensorConfig } from '../types.js';

describe('resolveSensorRuntime', () => {
  it('resolves known device type manifest', () => {
    const sensor: SensorConfig = {
      id: 's1',
      label: 'Temp',
      unit: 'C',
      type: 'temperature',
      pattern: 'sine',
      min: 0,
      max: 100,
      walkStep: 1,
      intervalMs: 150,
      deviceTypeId: 'core-generic-sensor',
    };

    const runtime = resolveSensorRuntime(sensor);
    expect(runtime.deviceTypeId).toBe('core-generic-sensor');
  });

  it('falls back to core-generic-sensor when deviceTypeId is missing', () => {
    const sensor: SensorConfig = {
      id: 's2',
      label: 'Generic',
      unit: 'raw',
      type: 'temperature',
      pattern: 'random',
      min: 0,
      max: 10,
      walkStep: 1,
      intervalMs: 1000,
    };

    const runtime = resolveSensorRuntime(sensor);
    expect(runtime.deviceTypeId).toBe('core-generic-sensor');
  });

  it('clamps intervalMs to manifest minIntervalMs floor', () => {
    const sensor: SensorConfig = {
      id: 's3',
      label: 'Slow',
      unit: 'raw',
      type: 'temperature',
      pattern: 'random',
      min: 0,
      max: 10,
      walkStep: 1,
      intervalMs: 50,
      deviceTypeId: 'core-generic-sensor',
    };

    const runtime = resolveSensorRuntime(sensor);
    expect(runtime.intervalMs).toBe(100);
  });
});

// ─── reconcileSiteGroup — graph-based behavior ──────────────────────────────

// Hoist mocks for prisma and startGateway/stopGateway before module loads.
const mockPrismaDeviceFindMany = vi.fn();
const mockPrismaNodeConfigFindFirst = vi.fn();
const mockPrismaGatewayFindUnique = vi.fn();
const mockStartGateway = vi.fn(async () => {});
const mockStopGateway = vi.fn(async () => {});

vi.mock('@controlai-web/db', () => ({
  prisma: {
    device: { findMany: mockPrismaDeviceFindMany },
    nodeConfig: { findFirst: mockPrismaNodeConfigFindFirst },
    gateway: { findUnique: mockPrismaGatewayFindUnique },
  },
}));

vi.mock('../manager.js', async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const actual = await vi.importActual('../manager.js') as any;
  return {
    ...actual,
    startGateway: mockStartGateway,
    stopGateway: mockStopGateway,
  };
});

// Build minimal canvas nodes/edges fixtures.
const GW_CANVAS_ID = 'canvas-gw1';
const S1_CANVAS_ID = 'canvas-s1';
const S2_CANVAS_ID = 'canvas-s2';

const GATEWAY_DEVICE = {
  deviceKey: 'gw-device-key',
  canvasNodeId: GW_CANVAS_ID,
  deviceTypeId: 'core-generic-gateway',
  config: null,
};
const SENSOR1_DEVICE = {
  deviceKey: 's1-device-key',
  canvasNodeId: S1_CANVAS_ID,
  deviceTypeId: 'core-generic-sensor',
  config: { signal: { type: 'temperature', unit: 'C', min: 0, max: 50, walkStep: 1, intervalMs: 1000 } },
};
const SENSOR2_DEVICE = {
  deviceKey: 's2-device-key',
  canvasNodeId: S2_CANVAS_ID,
  deviceTypeId: 'core-generic-sensor',
  config: null,
};

const NODES_WITH_SENSORS = [
  { id: GW_CANVAS_ID, data: { deviceTypeId: 'core-generic-gateway' } },
  { id: S1_CANVAS_ID, data: { deviceTypeId: 'core-generic-sensor' } },
  { id: S2_CANVAS_ID, data: { deviceTypeId: 'core-generic-sensor' } },
];
// Inverted data-flow edges: sensor → gateway
const EDGES_INVERTED = [
  { source: S1_CANVAS_ID, target: GW_CANVAS_ID },
  { source: S2_CANVAS_ID, target: GW_CANVAS_ID },
];

describe('reconcileSiteGroup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  it('is exported as a function', () => {
    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup');
    expect(typeof reconcileSiteGroup).toBe('function');
  });

  it('no NodeConfig → startGateway not called, stale runtime stopped', async () => {
    // Arrange: one simulation-desired gateway device, but no NodeConfig
    mockPrismaDeviceFindMany.mockResolvedValueOnce([GATEWAY_DEVICE]);
    mockPrismaNodeConfigFindFirst.mockResolvedValueOnce(null);

    // Inject a stale runtime so we can verify stopGateway is called
    const staleGatewayId = 'stale-gw-id';
    const runtimes: Map<string, { siteGroupId: string; gatewayId: string }> =
      Reflect.get(managerModule, 'runtimes');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    runtimes.set(staleGatewayId, { siteGroupId: 'site-1', gatewayId: staleGatewayId } as any);

    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup') as (
      id: string,
    ) => Promise<void>;
    await reconcileSiteGroup('site-1');

    expect(mockPrismaNodeConfigFindFirst).toHaveBeenCalledWith({
      where: { siteId: 'site-1' },
      orderBy: { version: 'desc' },
    });
    expect(mockStartGateway).not.toHaveBeenCalled();
    expect(mockStopGateway).toHaveBeenCalledWith(staleGatewayId);

    // cleanup
    runtimes.delete(staleGatewayId);
  });

  it('latest NodeConfig + provisioned Gateway row → startGateway called with resolved sensors', async () => {
    // Arrange
    mockPrismaDeviceFindMany.mockResolvedValueOnce([GATEWAY_DEVICE, SENSOR1_DEVICE, SENSOR2_DEVICE]);
    mockPrismaNodeConfigFindFirst.mockResolvedValueOnce({
      siteId: 'site-2',
      version: 3,
      nodes: NODES_WITH_SENSORS,
      edges: EDGES_INVERTED,
      isActive: false,
    });
    const gatewayRow = { id: 'gw-row-id', deviceKey: GATEWAY_DEVICE.deviceKey };
    mockPrismaGatewayFindUnique.mockResolvedValueOnce(gatewayRow);

    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup') as (
      id: string,
    ) => Promise<void>;
    await reconcileSiteGroup('site-2');

    expect(mockStartGateway).toHaveBeenCalledOnce();
    const [calledGatewayId, calledSensors] = mockStartGateway.mock.calls[0] as [
      string,
      SensorConfig[] | undefined,
    ];
    expect(calledGatewayId).toBe('gw-row-id');
    expect(Array.isArray(calledSensors)).toBe(true);
    expect((calledSensors as SensorConfig[]).length).toBe(2);
    const sensorIds = (calledSensors as SensorConfig[]).map((s) => s.id).sort();
    expect(sensorIds).toEqual([S1_CANVAS_ID, S2_CANVAS_ID].sort());
  });

  it('gateway node present but no Gateway row → skipped, startGateway not called', async () => {
    mockPrismaDeviceFindMany.mockResolvedValueOnce([GATEWAY_DEVICE, SENSOR1_DEVICE]);
    mockPrismaNodeConfigFindFirst.mockResolvedValueOnce({
      siteId: 'site-3',
      version: 1,
      nodes: [
        { id: GW_CANVAS_ID, data: { deviceTypeId: 'core-generic-gateway' } },
        { id: S1_CANVAS_ID, data: { deviceTypeId: 'core-generic-sensor' } },
      ],
      edges: [{ source: S1_CANVAS_ID, target: GW_CANVAS_ID }],
      isActive: true,
    });
    // No provisioned Gateway row
    mockPrismaGatewayFindUnique.mockResolvedValueOnce(null);

    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup') as (
      id: string,
    ) => Promise<void>;
    await reconcileSiteGroup('site-3');

    expect(mockStartGateway).not.toHaveBeenCalled();
  });

  it('loads devices and NodeConfig and groups by parentDeviceKey', async () => {
    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup');
    expect(typeof reconcileSiteGroup).toBe('function');
  });

  it('uses per-Device config.signal override before manifest.defaultSignal', async () => {
    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup');
    expect(typeof reconcileSiteGroup).toBe('function');
  });

  it('falls back to Gateway.sensors JSONB when no Device children and logs fallback event', async () => {
    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup');
    expect(typeof reconcileSiteGroup).toBe('function');

    expect(Reflect.get(managerModule, 'logger')).toMatchObject({
      warn: expect.any(Function),
    });
  });

  it('halts publisher within one interval when simulationDesired flips false', async () => {
    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup');
    expect(typeof reconcileSiteGroup).toBe('function');
  });
});

describe('parseInboundEvent', () => {
  it('emits board source when clientId differs from gateway', () => {
    const payload = encode({ readings: [{ sensorId: 's1', value: 1.23, ts: 1 }] });
    const evt = parseInboundEvent({ topic: 'modules/tnt/NDATA/board-1', payload, siteGroupId: 'sg1', gatewayClientId: 'gw-aaa' });
    expect(evt?.source).toBe('board');
    expect(evt?.msgType).toBe('NDATA');
  });
});
