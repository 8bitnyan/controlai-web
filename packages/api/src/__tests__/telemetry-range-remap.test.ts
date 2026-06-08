import { describe, it, expect, vi, beforeEach } from 'vitest';
import { callDaemon } from '../lib/daemon-client';
import { resolveInstanceForOrg } from '../lib/resolve-instance-for-org';
import { telemetryRouter } from '../routers/telemetry';
import { resolveDaemonRowKey } from '../lib/resolve-daemon-row-key';

vi.mock('../lib/daemon-client', async () => {
  const actual = await vi.importActual<typeof import('../lib/daemon-client')>('../lib/daemon-client');
  return { ...actual, callDaemon: vi.fn() };
});

vi.mock('../lib/resolve-instance-for-org', () => ({
  resolveInstanceForOrg: vi.fn(),
}));

const MOCK_ORG_ID = 'ckaaaaaaaaaaaaaaaaaaaaaaa';
const MOCK_SITE_ID = 'ckbbbbbbbbbbbbbbbbbbbbbbb';
const MOCK_TENANT_ID = 'tnt_factory-qa-unclaimed';
const MOCK_INSTANCE = { baseURL: 'https://daemon.example.com', bearerTokenEnc: 'enc' };
const PROVISIONED_BROKER = { id: 'broker-1', siteId: MOCK_SITE_ID, controlaiTenantId: MOCK_TENANT_ID };

// Canvas node ids (what the daemon emits as sensorId for simulated sensors)
const TILT_NODE_ID = '0523a6fa-cf37-400e-b7c5-d736099591e8';
const SENSOR_INPUT_NODE_ID = '5bcee2e5-0000-0000-0000-000000000001';

// Prisma deviceKeys (cuids)
const TILT_DEVICE_KEY = 'cmtilt000000000000000tilt';
const SENSOR_DEVICE_KEY = 'cmsensor0000000000000snsr';
const REAL_DEVICE_KEY = 'cmreal0000000000000000001';

// Simulated gateway realUuid
const GW_REAL_UUID = 'gw-5ec93fb6';
// Real board hex realUuid
const REAL_BOARD_UUID = 'A1B2C3D4E5F60000';

const DEVICES = [
  { deviceKey: TILT_DEVICE_KEY, realUuid: `sim-${TILT_NODE_ID}`, canvasNodeId: TILT_NODE_ID },
  { deviceKey: SENSOR_DEVICE_KEY, realUuid: `sim-${SENSOR_INPUT_NODE_ID}`, canvasNodeId: SENSOR_INPUT_NODE_ID },
  { deviceKey: REAL_DEVICE_KEY, realUuid: REAL_BOARD_UUID, canvasNodeId: null },
];

function makeCaller(devices: object[] = DEVICES) {
  return telemetryRouter.createCaller({
    prisma: {
      organizationMember: {
        findUnique: vi.fn().mockResolvedValue({ userId: 'user-1', orgId: MOCK_ORG_ID }),
      },
      broker: { findFirst: vi.fn().mockResolvedValue(PROVISIONED_BROKER) },
      device: { findMany: vi.fn().mockResolvedValue(devices) },
    },
    orgId: MOCK_ORG_ID,
    userId: 'user-1',
    session: { user: { id: 'user-1' } },
  } as never);
}

const RANGE_INPUT = {
  orgId: MOCK_ORG_ID,
  siteId: MOCK_SITE_ID,
  start: '2026-01-01T00:00:00.000Z',
  end: '2026-01-02T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveInstanceForOrg).mockResolvedValue(MOCK_INSTANCE as never);
});

describe('telemetry.range — TSDB row remap', () => {
  it('simulated sensor row: sensorId=canvasNodeId is remapped to Prisma deviceKey with sensorId dropped', async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { deviceKey: GW_REAL_UUID, sensorId: TILT_NODE_ID, value: 21.093, ts: '2026-01-01T12:00:00.000Z' },
    ] as never);

    const result = await makeCaller().range(RANGE_INPUT);
    expect(result.available).toBe(true);
    expect(result.rows).toHaveLength(1);
    // deviceKey remapped to Prisma cuid; sensorId dropped (it was the canvas nodeId)
    expect(result.rows[0]).toEqual({ deviceKey: TILT_DEVICE_KEY, value: 21.093, ts: '2026-01-01T12:00:00.000Z' });
    expect(result.rows[0]).not.toHaveProperty('sensorId');
  });

  it('real board row: deviceKey=realUuid is remapped to Prisma deviceKey with sensorId preserved', async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { deviceKey: REAL_BOARD_UUID, sensorId: 'channel-1', value: 42.0, ts: '2026-01-01T12:00:00.000Z' },
    ] as never);

    const result = await makeCaller().range(RANGE_INPUT);
    expect(result.available).toBe(true);
    expect(result.rows).toHaveLength(1);
    // deviceKey remapped; sensorId preserved as a real signal channel
    expect(result.rows[0]).toEqual({
      deviceKey: REAL_DEVICE_KEY,
      sensorId: 'channel-1',
      value: 42.0,
      ts: '2026-01-01T12:00:00.000Z',
    });
  });

  it('unmatched row passes through unchanged', async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { deviceKey: 'unknown-gw-xyz', sensorId: 'unknown-node-id', value: 7.0, ts: '2026-01-01T12:00:00.000Z' },
    ] as never);

    const result = await makeCaller().range(RANGE_INPUT);
    expect(result.available).toBe(true);
    expect(result.rows).toHaveLength(1);
    // Neither byNode nor byUuid matched — row is untouched
    expect(result.rows[0]).toEqual({
      deviceKey: 'unknown-gw-xyz',
      sensorId: 'unknown-node-id',
      value: 7.0,
      ts: '2026-01-01T12:00:00.000Z',
    });
  });

  it('multiple mixed rows in one response are each remapped correctly', async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { deviceKey: GW_REAL_UUID, sensorId: TILT_NODE_ID, value: 21.093, ts: '2026-01-01T12:00:00.000Z' },
      { deviceKey: GW_REAL_UUID, sensorId: SENSOR_INPUT_NODE_ID, value: 5.5, ts: '2026-01-01T12:01:00.000Z' },
      { deviceKey: REAL_BOARD_UUID, sensorId: 'ch-0', value: 100.0, ts: '2026-01-01T12:02:00.000Z' },
      { deviceKey: 'no-match', value: 0.0, ts: '2026-01-01T12:03:00.000Z' },
    ] as never);

    const result = await makeCaller().range(RANGE_INPUT);
    expect(result.available).toBe(true);
    expect(result.rows).toHaveLength(4);
    // Simulated tilt → remapped, sensorId dropped
    expect(result.rows[0]).toEqual({ deviceKey: TILT_DEVICE_KEY, value: 21.093, ts: '2026-01-01T12:00:00.000Z' });
    // Simulated sensor-input → remapped, sensorId dropped
    expect(result.rows[1]).toEqual({ deviceKey: SENSOR_DEVICE_KEY, value: 5.5, ts: '2026-01-01T12:01:00.000Z' });
    // Real board → remapped, sensorId kept
    expect(result.rows[2]).toEqual({ deviceKey: REAL_DEVICE_KEY, sensorId: 'ch-0', value: 100.0, ts: '2026-01-01T12:02:00.000Z' });
    // Unmatched → pass-through
    expect(result.rows[3]).toEqual({ deviceKey: 'no-match', value: 0.0, ts: '2026-01-01T12:03:00.000Z' });
  });

  it('empty device list: all rows pass through unchanged', async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { deviceKey: GW_REAL_UUID, sensorId: TILT_NODE_ID, value: 1.0, ts: '2026-01-01T12:00:00.000Z' },
    ] as never);

    const result = await makeCaller([]).range(RANGE_INPUT);
    expect(result.available).toBe(true);
    // No devices → no byNode/byUuid entries → row unchanged
    expect(result.rows[0]).toEqual({
      deviceKey: GW_REAL_UUID,
      sensorId: TILT_NODE_ID,
      value: 1.0,
      ts: '2026-01-01T12:00:00.000Z',
    });
  });

  it('daemon returns empty array → rows is empty', async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([] as never);
    const result = await makeCaller().range(RANGE_INPUT);
    expect(result).toEqual({ available: true, rows: [] });
  });

  it('real board row with composite deviceKey (<hwid>:<channel>) remaps to Prisma deviceKey, channel preserved as sensorId', async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { deviceKey: `${REAL_BOARD_UUID}:0`, value: 55.5, ts: '2026-01-01T12:00:00.000Z' },
    ] as never);

    const result = await makeCaller().range(RANGE_INPUT);
    expect(result.available).toBe(true);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toEqual({
      deviceKey: REAL_DEVICE_KEY,
      sensorId: '0',
      value: 55.5,
      ts: '2026-01-01T12:00:00.000Z',
    });
  });

  it('real board row with composite sensorId (<hwid>:<channel>) remaps to Prisma deviceKey, channel preserved as sensorId', async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { sensorId: `${REAL_BOARD_UUID}:1`, value: 99.0, ts: '2026-01-01T12:00:00.000Z' },
    ] as never);

    const result = await makeCaller().range(RANGE_INPUT);
    expect(result.available).toBe(true);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toEqual({
      deviceKey: REAL_DEVICE_KEY,
      sensorId: '1',
      value: 99.0,
      ts: '2026-01-01T12:00:00.000Z',
    });
  });

  it('bare-hwid deviceKey (back-compat) still remaps', async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { deviceKey: REAL_BOARD_UUID, sensorId: 'legacy-channel', value: 3.14, ts: '2026-01-01T12:00:00.000Z' },
    ] as never);

    const result = await makeCaller().range(RANGE_INPUT);
    expect(result.available).toBe(true);
    expect(result.rows[0]).toEqual({
      deviceKey: REAL_DEVICE_KEY,
      sensorId: 'legacy-channel',
      value: 3.14,
      ts: '2026-01-01T12:00:00.000Z',
    });
  });

  it('two channels from same real board are remapped distinctly via sensorId', async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { deviceKey: `${REAL_BOARD_UUID}:0`, value: 10.0, ts: '2026-01-01T12:00:00.000Z' },
      { deviceKey: `${REAL_BOARD_UUID}:1`, value: 20.0, ts: '2026-01-01T12:00:01.000Z' },
    ] as never);

    const result = await makeCaller().range(RANGE_INPUT);
    expect(result.available).toBe(true);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual({ deviceKey: REAL_DEVICE_KEY, sensorId: '0', value: 10.0, ts: '2026-01-01T12:00:00.000Z' });
    expect(result.rows[1]).toEqual({ deviceKey: REAL_DEVICE_KEY, sensorId: '1', value: 20.0, ts: '2026-01-01T12:00:01.000Z' });
  });
});

// ---------------------------------------------------------------------------
// Unit tests for the pure helper
// ---------------------------------------------------------------------------

describe('resolveDaemonRowKey — pure helper', () => {
  const NODE_ID = 'aaaaaaaa-0000-0000-0000-000000000001';
  const PRISMA_SIM_KEY = 'cmsim00000000000000000001';
  const PRISMA_REAL_KEY = 'cmreal0000000000000000001';
  const HW_ID = 'DEADBEEF00000000';

  const byNode = new Map([[NODE_ID, PRISMA_SIM_KEY]]);
  const byUuid = new Map([[HW_ID, PRISMA_REAL_KEY]]);

  it('sim: exact sensorId=canvasNodeId match → no resolvedSensorId', () => {
    const r = resolveDaemonRowKey(NODE_ID, 'gw-abc', byNode, byUuid);
    expect(r).toEqual({ deviceKey: PRISMA_SIM_KEY, resolvedSensorId: undefined });
  });

  it('real board: bare hwid as deviceKey → resolvedSensorId=original sensorId', () => {
    const r = resolveDaemonRowKey('ch-raw', HW_ID, byNode, byUuid);
    expect(r).toEqual({ deviceKey: PRISMA_REAL_KEY, resolvedSensorId: 'ch-raw' });
  });

  it('real board: composite deviceKey <hwid>:<ch> → resolvedSensorId=channel', () => {
    const r = resolveDaemonRowKey(undefined, `${HW_ID}:0`, byNode, byUuid);
    expect(r).toEqual({ deviceKey: PRISMA_REAL_KEY, resolvedSensorId: '0' });
  });

  it('real board: composite sensorId <hwid>:<ch> → resolvedSensorId=channel', () => {
    const r = resolveDaemonRowKey(`${HW_ID}:2`, undefined, byNode, byUuid);
    expect(r).toEqual({ deviceKey: PRISMA_REAL_KEY, resolvedSensorId: '2' });
  });

  it('composite channel with colon in channel part is preserved verbatim', () => {
    const r = resolveDaemonRowKey(undefined, `${HW_ID}:rs485:3`, byNode, byUuid);
    expect(r).toEqual({ deviceKey: PRISMA_REAL_KEY, resolvedSensorId: 'rs485:3' });
  });

  it('no match → null', () => {
    expect(resolveDaemonRowKey('unknown', 'unknown-key', byNode, byUuid)).toBeNull();
  });

  it('undefined sensorId and undefined deviceKey → null', () => {
    expect(resolveDaemonRowKey(undefined, undefined, byNode, byUuid)).toBeNull();
  });
});
