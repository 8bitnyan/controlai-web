import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import * as managerModule from '../manager.js';
import { resolveSensorRuntime } from '../manager.js';
import { parseInboundEvent } from '../manager.js';
import { encode, decode } from 'cbor-x';
import type { SensorConfig } from '../types.js';

// ─── reconcileSiteGroup — graph-based behavior ──────────────────────────────
//
// reconcileSiteGroup, startGateway, and stopGateway all live in the same module.
// vi.mock cannot intercept internal (same-module) calls, so behavior is verified
// through the underlying dependency mocks (@controlai-web/db, mqtt, crypto).
//
// Use vi.hoisted() so refs are available when vi.mock factories are hoisted.
const {
  mockPrismaDeviceFindMany,
  mockPrismaNodeConfigFindFirst,
  mockPrismaGatewayFindMany,
  mockPrismaGatewayFindUnique,
  mockPrismaGatewayFindUniqueOrThrow,
  mockPrismaGatewayUpdate,
  mockMqttConnect,
  fakeMqttClient,
} = vi.hoisted(() => {
  // Fake MQTT client that never fires 'connect' events so startGateway
  // completes its setup without actual network I/O.
  const fakeMqttClient = {
    on: vi.fn(),
    end: vi.fn(),
    connected: false,
    publish: vi.fn(),
    subscribe: vi.fn(),
    reconnecting: false,
  };
  return {
    mockPrismaDeviceFindMany: vi.fn(),
    mockPrismaNodeConfigFindFirst: vi.fn(),
    mockPrismaGatewayFindMany: vi.fn(),
    mockPrismaGatewayFindUnique: vi.fn(),
    mockPrismaGatewayFindUniqueOrThrow: vi.fn(),
    mockPrismaGatewayUpdate: vi.fn(),
    mockMqttConnect: vi.fn(),
    fakeMqttClient,
  };
});

vi.mock('@controlai-web/db', () => ({
  prisma: {
    device: { findMany: mockPrismaDeviceFindMany },
    nodeConfig: { findFirst: mockPrismaNodeConfigFindFirst },
    gateway: {
      findMany: mockPrismaGatewayFindMany,
      findUnique: mockPrismaGatewayFindUnique,
      findUniqueOrThrow: mockPrismaGatewayFindUniqueOrThrow,
      update: mockPrismaGatewayUpdate,
    },
  },
}));

// Stub mqtt so startGateway never opens a real TCP connection.
vi.mock('mqtt', () => ({
  default: { connect: mockMqttConnect },
  connect: mockMqttConnect,
}));

// Stub crypto so decryptToken is a pass-through (no real AES decrypt needed).
vi.mock('../crypto.js', () => ({
  decryptToken: (t: string) => t ?? '',
}));

// ─── Fixtures ────────────────────────────────────────────────────────────────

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

/** Minimal Gateway row that satisfies loadGateway without opening any connections. */
function makeGatewayRow(id = 'gw-row-id'): Record<string, unknown> {
  return {
    id,
    canvasNodeId: GW_CANVAS_ID,
    siteId: 'site-2',
    label: 'GW1',
    kind: 'edge',
    mode: 'json', // avoids TLS/CBOR code paths in startGateway
    endpointURL: 'mqtts://localhost:8883',
    tlsServername: null,
    brokerHost: 'localhost',
    brokerPort: 8883,
    groupId: 'grp1',
    clientId: 'client1',
    // With mode='json' we still call decryptToken, but the stub makes it pass-through.
    rootCaPemEnc: 'FAKE_CA',
    clientCertPemEnc: 'FAKE_CERT',
    clientKeyPemEnc: 'FAKE_KEY',
    sensors: [],
    jsonTopicTemplate: null,
    desiredState: 'running',
    lastStatus: 'disconnected',
    lastError: null,
    deviceKey: GATEWAY_DEVICE.deviceKey,
  };
}

const NODES_WITH_SENSORS = [
  { id: GW_CANVAS_ID, data: { deviceTypeId: 'core-generic-gateway' } },
  { id: S1_CANVAS_ID, data: { deviceTypeId: 'core-generic-sensor' } },
  { id: S2_CANVAS_ID, data: { deviceTypeId: 'core-generic-sensor' } },
];
// Inverted data-flow edges: sensor → gateway (canonical canvas shape that
// previously broke the parentDeviceKey-based resolver).
const EDGES_INVERTED = [
  { source: S1_CANVAS_ID, target: GW_CANVAS_ID },
  { source: S2_CANVAS_ID, target: GW_CANVAS_ID },
];

// ─── resolveSensorRuntime ─────────────────────────────────────────────────────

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

// ─── reconcileSiteGroup ───────────────────────────────────────────────────────

describe('reconcileSiteGroup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // resetAllMocks clears both call history AND queued mockResolvedValueOnce
    // return values, preventing state leakage between tests.
    vi.resetAllMocks();
    // Restore default implementations after reset.
    mockPrismaGatewayUpdate.mockResolvedValue({});
    mockPrismaGatewayFindMany.mockResolvedValue([]); // used by watchdog / ensureAllGatewayListeners
    mockMqttConnect.mockReturnValue(fakeMqttClient);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is exported as a function', () => {
    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup');
    expect(typeof reconcileSiteGroup).toBe('function');
  });

  it('no NodeConfig → nodeConfig queried, no startGateway (no mqtt connect, no desiredState=running update)', async () => {
    // Arrange: simulation-desired gateway device but no NodeConfig row.
    mockPrismaDeviceFindMany.mockResolvedValueOnce([GATEWAY_DEVICE]);
    mockPrismaNodeConfigFindFirst.mockResolvedValueOnce(null);

    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup') as (
      id: string,
    ) => Promise<void>;
    await reconcileSiteGroup('site-1');

    // NodeConfig was queried with the expected shape.
    expect(mockPrismaNodeConfigFindFirst).toHaveBeenCalledWith({
      where: { siteId: 'site-1' },
      orderBy: { version: 'desc' },
    });

    // startGateway was never triggered: no MQTT connection, no runtime update.
    expect(mockMqttConnect).not.toHaveBeenCalled();
    const runningUpdates = mockPrismaGatewayUpdate.mock.calls.filter(
      (c) => (c[0] as { data?: { desiredState?: string } })?.data?.desiredState === 'running',
    );
    expect(runningUpdates).toHaveLength(0);
  });

  it('latest NodeConfig + provisioned Gateway row → startGateway invoked with resolved sensors', async () => {
    // Arrange: gateway + 2 sensors in inverted data-flow topology.
    mockPrismaDeviceFindMany.mockResolvedValueOnce([GATEWAY_DEVICE, SENSOR1_DEVICE, SENSOR2_DEVICE]);
    mockPrismaNodeConfigFindFirst.mockResolvedValueOnce({
      siteId: 'site-2',
      version: 3,
      nodes: NODES_WITH_SENSORS,
      edges: EDGES_INVERTED,
      isActive: false, // draft/unapplied — simulator uses it anyway
    });

    // reconcileSiteGroup calls gateway.findUnique to look up the provisioned row.
    const gwRow = makeGatewayRow();
    mockPrismaGatewayFindUnique.mockResolvedValueOnce({ id: gwRow.id, deviceKey: GATEWAY_DEVICE.deviceKey });

    // startGateway calls loadGateway → findUniqueOrThrow, then update.
    mockPrismaGatewayFindUniqueOrThrow.mockResolvedValueOnce(gwRow);

    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup') as (
      id: string,
    ) => Promise<void>;
    await reconcileSiteGroup('site-2');

    // findUnique was called to resolve the provisioned Gateway row by deviceKey.
    expect(mockPrismaGatewayFindUnique).toHaveBeenCalledWith({
      where: { deviceKey: GATEWAY_DEVICE.deviceKey },
    });

    // The observable side-effect of startGateway running: it updates desiredState='running'.
    const runningUpdate = mockPrismaGatewayUpdate.mock.calls.find(
      (c) => (c[0] as { data?: { desiredState?: string } })?.data?.desiredState === 'running',
    );
    expect(runningUpdate).toBeDefined();
    expect((runningUpdate![0] as { where?: { id?: string } }).where?.id).toBe(gwRow.id);

    // mqtt.connect was called exactly once (startGateway opened its connection).
    expect(mockMqttConnect).toHaveBeenCalledOnce();
  });

  it('gateway node present but no Gateway row → skipped (startGateway not invoked)', async () => {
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
    // No provisioned Gateway row — not yet provisioned.
    mockPrismaGatewayFindUnique.mockResolvedValueOnce(null);

    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup') as (
      id: string,
    ) => Promise<void>;
    await reconcileSiteGroup('site-3');

    // startGateway was never invoked: no MQTT connection opened.
    expect(mockMqttConnect).not.toHaveBeenCalled();
    const runningUpdates = mockPrismaGatewayUpdate.mock.calls.filter(
      (c) => (c[0] as { data?: { desiredState?: string } })?.data?.desiredState === 'running',
    );
    expect(runningUpdates).toHaveLength(0);
  });

  // A fake MQTT client that records its event handlers so a test can
  // synchronously drive the post-connect publish path (NBIRTH etc.).
  function makeConnectingClient() {
    const handlers: Record<string, (...a: unknown[]) => void> = {};
    const client = {
      on: vi.fn((ev: string, cb: (...a: unknown[]) => void) => {
        handlers[ev] = cb;
        return client;
      }),
      end: vi.fn(),
      connected: true,
      publish: vi.fn(),
      subscribe: vi.fn((_t: string, _o: unknown, cb?: (e: Error | null) => void) => cb?.(null)),
      reconnecting: false,
      fireConnect: () => handlers.connect?.(),
    };
    return client;
  }

  it('resolves multiple gateways from the graph and starts each provisioned gateway', async () => {
    const GW2_CANVAS_ID = 'canvas-gw2';
    const S3_CANVAS_ID = 'canvas-s3';
    const gw2Device = { deviceKey: 'gw2-device-key', canvasNodeId: GW2_CANVAS_ID, deviceTypeId: 'core-generic-gateway', config: null };
    const s3Device = { deviceKey: 's3-device-key', canvasNodeId: S3_CANVAS_ID, deviceTypeId: 'core-generic-sensor', config: null };

    mockPrismaDeviceFindMany.mockResolvedValueOnce([GATEWAY_DEVICE, SENSOR1_DEVICE, gw2Device, s3Device]);
    mockPrismaNodeConfigFindFirst.mockResolvedValueOnce({
      siteId: 'site-multi',
      version: 1,
      nodes: [
        { id: GW_CANVAS_ID, data: { deviceTypeId: 'core-generic-gateway' } },
        { id: S1_CANVAS_ID, data: { deviceTypeId: 'core-generic-sensor' } },
        { id: GW2_CANVAS_ID, data: { deviceTypeId: 'core-generic-gateway' } },
        { id: S3_CANVAS_ID, data: { deviceTypeId: 'core-generic-sensor' } },
      ],
      edges: [
        { source: S1_CANVAS_ID, target: GW_CANVAS_ID },
        { source: S3_CANVAS_ID, target: GW2_CANVAS_ID },
      ],
      isActive: true,
    });

    const gw1Row = makeGatewayRow('gw1-row');
    const gw1RowId = gw1Row.id as string;
    const gw2Base = makeGatewayRow('gw2-row');
    const gw2RowId = gw2Base.id as string;
    const gw2Row = { ...gw2Base, canvasNodeId: GW2_CANVAS_ID, deviceKey: gw2Device.deviceKey, clientId: 'client2' };
    mockPrismaGatewayFindUnique.mockImplementation((args: { where: { deviceKey: string } }) => {
      if (args.where.deviceKey === GATEWAY_DEVICE.deviceKey) return Promise.resolve({ id: gw1RowId, deviceKey: GATEWAY_DEVICE.deviceKey });
      if (args.where.deviceKey === gw2Device.deviceKey) return Promise.resolve({ id: gw2RowId, deviceKey: gw2Device.deviceKey });
      return Promise.resolve(null);
    });
    mockPrismaGatewayFindUniqueOrThrow.mockImplementation((args: { where: { id: string } }) => {
      if (args.where.id === gw1RowId) return Promise.resolve(gw1Row);
      if (args.where.id === gw2RowId) return Promise.resolve(gw2Row);
      return Promise.reject(new Error('no row'));
    });

    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup') as (id: string) => Promise<void>;
    await reconcileSiteGroup('site-multi');

    // device query used the simulationDesired gate with the graph-resolution select set
    expect(mockPrismaDeviceFindMany).toHaveBeenCalledWith({
      where: { siteId: 'site-multi', simulationDesired: true },
      select: { deviceKey: true, canvasNodeId: true, deviceTypeId: true, config: true },
    });
    // both gateways opened MQTT connections
    expect(mockMqttConnect).toHaveBeenCalledTimes(2);
    // both gateway rows persisted desiredState='running'
    const runningIds = mockPrismaGatewayUpdate.mock.calls
      .filter((c) => (c[0] as { data?: { desiredState?: string } })?.data?.desiredState === 'running')
      .map((c) => (c[0] as { where?: { id?: string } }).where?.id);
    expect(runningIds).toContain(gw1RowId);
    expect(runningIds).toContain(gw2RowId);
  });

  it('passes per-Device config.signal overrides through to the gateway NBIRTH sensor settings', async () => {
    mockPrismaDeviceFindMany.mockResolvedValueOnce([GATEWAY_DEVICE, SENSOR1_DEVICE]);
    mockPrismaNodeConfigFindFirst.mockResolvedValueOnce({
      siteId: 'site-cbor',
      version: 1,
      nodes: [
        { id: GW_CANVAS_ID, data: { deviceTypeId: 'core-generic-gateway' } },
        { id: S1_CANVAS_ID, data: { deviceTypeId: 'core-generic-sensor' } },
      ],
      edges: [{ source: S1_CANVAS_ID, target: GW_CANVAS_ID }],
      isActive: true,
    });
    const cborBase = makeGatewayRow('gw-cbor');
    const cborRowId = cborBase.id as string;
    const cborRow = { ...cborBase, mode: 'cbor-modules-cloud' };
    mockPrismaGatewayFindUnique.mockResolvedValueOnce({ id: cborRowId, deviceKey: GATEWAY_DEVICE.deviceKey });
    mockPrismaGatewayFindUniqueOrThrow.mockResolvedValue(cborRow);

    const connecting = makeConnectingClient();
    mockMqttConnect.mockReturnValueOnce(connecting);

    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup') as (id: string) => Promise<void>;
    await reconcileSiteGroup('site-cbor');

    // drive the post-connect path → publishes NBIRTH with the resolved sensors
    connecting.fireConnect();

    const nbirthCall = connecting.publish.mock.calls.find(
      ([topic]) => typeof topic === 'string' && topic.includes('/NBIRTH/'),
    );
    expect(nbirthCall).toBeDefined();
    const decoded = decode(nbirthCall![1] as Buffer) as {
      settings: { sensors: Array<{ id: string; type: string; unit: string; min: number; max: number; intervalMs: number }> };
    };
    const sensor = decoded.settings.sensors.find((s) => s.id === S1_CANVAS_ID);
    expect(sensor).toBeDefined();
    // SENSOR1_DEVICE.config.signal override (temperature / C / 0–50) wins over manifest defaults
    expect(sensor!.type).toBe('temperature');
    expect(sensor!.unit).toBe('C');
    expect(sensor!.min).toBe(0);
    expect(sensor!.max).toBe(50);
  });

  it('gateway node that is not simulation-desired (absent from device set) is not started', async () => {
    // Only the sensor is simulation-desired; the gateway device is NOT returned,
    // so the resolver must yield no gateway groups.
    mockPrismaDeviceFindMany.mockResolvedValueOnce([SENSOR1_DEVICE]);
    mockPrismaNodeConfigFindFirst.mockResolvedValueOnce({
      siteId: 'site-nogw',
      version: 1,
      nodes: [
        { id: GW_CANVAS_ID, data: { deviceTypeId: 'core-generic-gateway' } },
        { id: S1_CANVAS_ID, data: { deviceTypeId: 'core-generic-sensor' } },
      ],
      edges: [{ source: S1_CANVAS_ID, target: GW_CANVAS_ID }],
      isActive: true,
    });

    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup') as (id: string) => Promise<void>;
    await reconcileSiteGroup('site-nogw');

    // no gateway group → no provisioned-row lookup and no MQTT connection
    expect(mockPrismaGatewayFindUnique).not.toHaveBeenCalled();
    expect(mockMqttConnect).not.toHaveBeenCalled();
  });

  it('halts a running gateway when its device is no longer simulation-desired', async () => {
    // Reconcile #1: gateway is simulation-desired → started.
    mockPrismaDeviceFindMany.mockResolvedValueOnce([GATEWAY_DEVICE, SENSOR1_DEVICE]);
    mockPrismaNodeConfigFindFirst.mockResolvedValueOnce({
      siteId: 'site-halt',
      version: 1,
      nodes: [
        { id: GW_CANVAS_ID, data: { deviceTypeId: 'core-generic-gateway' } },
        { id: S1_CANVAS_ID, data: { deviceTypeId: 'core-generic-sensor' } },
      ],
      edges: [{ source: S1_CANVAS_ID, target: GW_CANVAS_ID }],
      isActive: true,
    });
    const haltBase = makeGatewayRow('gw-halt');
    const haltRowId = haltBase.id as string;
    const haltRow = { ...haltBase, siteId: 'site-halt' };
    mockPrismaGatewayFindUnique.mockResolvedValueOnce({ id: haltRowId, deviceKey: GATEWAY_DEVICE.deviceKey });
    // loadGateway (findUniqueOrThrow) is used by startGateway, stopGateway, and ensureGatewayListener.
    mockPrismaGatewayFindUniqueOrThrow.mockResolvedValue(haltRow);

    const reconcileSiteGroup = Reflect.get(managerModule, 'reconcileSiteGroup') as (id: string) => Promise<void>;
    await reconcileSiteGroup('site-halt');
    expect(mockMqttConnect).toHaveBeenCalledTimes(1);

    // Reconcile #2: nothing simulation-desired → the running gateway must halt.
    mockMqttConnect.mockClear();
    mockPrismaDeviceFindMany.mockResolvedValueOnce([]);
    mockPrismaNodeConfigFindFirst.mockResolvedValueOnce({
      siteId: 'site-halt',
      version: 2,
      nodes: [],
      edges: [],
      isActive: true,
    });

    await reconcileSiteGroup('site-halt');

    // stopGateway persisted desiredState='stopped' for the halted gateway row.
    const stopped = mockPrismaGatewayUpdate.mock.calls.find(
      (c) =>
        (c[0] as { data?: { desiredState?: string } })?.data?.desiredState === 'stopped' &&
        (c[0] as { where?: { id?: string } }).where?.id === haltRowId,
    );
    expect(stopped).toBeDefined();
  });
});

// ─── parseInboundEvent ────────────────────────────────────────────────────────

describe('parseInboundEvent', () => {
  it('emits board source when clientId differs from gateway', () => {
    const payload = encode({ readings: [{ sensorId: 's1', value: 1.23, ts: 1 }] });
    const evt = parseInboundEvent({ topic: 'modules/tnt/NDATA/board-1', payload, siteGroupId: 'sg1', gatewayClientId: 'gw-aaa' });
    expect(evt?.source).toBe('board');
    expect(evt?.msgType).toBe('NDATA');
  });
});
