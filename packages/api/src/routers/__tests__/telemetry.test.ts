import { describe, expect, it, vi, beforeEach } from 'vitest';
import { DaemonError, callDaemon } from '../../lib/daemon-client';
import { resolveInstanceForOrg } from '../../lib/resolve-instance-for-org';
import { telemetryRouter } from '../telemetry';

vi.mock('../../lib/daemon-client', async () => {
  const actual = await vi.importActual<typeof import('../../lib/daemon-client')>('../../lib/daemon-client');
  return { ...actual, callDaemon: vi.fn() };
});

vi.mock('../../lib/resolve-instance-for-org', () => ({
  resolveInstanceForOrg: vi.fn(),
}));

const MOCK_ORG_ID = 'ckaaaaaaaaaaaaaaaaaaaaaaa';
const MOCK_SITE_ID = 'ckbbbbbbbbbbbbbbbbbbbbbbb';
const MOCK_TENANT_ID = 'tenant-abc';
const MOCK_INSTANCE = { baseURL: 'https://daemon.example.com', bearerTokenEnc: 'enc' };

/** Minimal broker with a provisioned tenant ID. */
const PROVISIONED_BROKER = { id: 'broker-1', siteId: MOCK_SITE_ID, controlaiTenantId: MOCK_TENANT_ID };
/** Broker that has no tenant ID yet (not provisioned). */
const UNPROVISIONED_BROKER = { id: 'broker-2', siteId: MOCK_SITE_ID, controlaiTenantId: null };

function makeCaller(brokerRow: object | null, devices: object[] = []) {
  return telemetryRouter.createCaller({
    prisma: {
      organizationMember: {
        findUnique: vi.fn().mockResolvedValue({ userId: 'user-1', orgId: MOCK_ORG_ID }),
      },
      broker: { findFirst: vi.fn().mockResolvedValue(brokerRow) },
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

describe('telemetry.range', () => {
  it('returns available:false reason:unprovisioned when broker has no controlaiTenantId', async () => {
    const caller = makeCaller(UNPROVISIONED_BROKER);
    const result = await caller.range(RANGE_INPUT);
    expect(result).toEqual({ available: false, reason: 'unprovisioned', rows: [] });
    expect(callDaemon).not.toHaveBeenCalled();
  });

  it('returns available:true with mapped rows on daemon success', async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([
      { value: 42, ts: '2026-01-01T12:00:00.000Z', sensorId: 'sensor-1' },
      { value: 99.5, ts: '2026-01-01T13:00:00.000Z', deviceKey: 'dev-key-1' },
    ] as never);
    const caller = makeCaller(PROVISIONED_BROKER);
    const result = await caller.range(RANGE_INPUT);
    expect(result.available).toBe(true);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual({ value: 42, ts: '2026-01-01T12:00:00.000Z', sensorId: 'sensor-1' });
    expect(result.rows[1]).toEqual({ value: 99.5, ts: '2026-01-01T13:00:00.000Z', deviceKey: 'dev-key-1' });
  });

  it('returns available:true with empty rows when daemon returns []', async () => {
    vi.mocked(callDaemon).mockResolvedValueOnce([] as never);
    const caller = makeCaller(PROVISIONED_BROKER);
    const result = await caller.range(RANGE_INPUT);
    expect(result).toEqual({ available: true, rows: [] });
  });

  it('returns available:false reason:endpoint-missing on daemon 404 DaemonError', async () => {
    vi.mocked(callDaemon).mockRejectedValueOnce(
      new DaemonError(404, 'Not Found', 'https://daemon.example.com/v1/tenants/tenant-abc/tsdb/query'),
    );
    const caller = makeCaller(PROVISIONED_BROKER);
    const result = await caller.range(RANGE_INPUT);
    expect(result).toEqual({ available: false, reason: 'endpoint-missing', rows: [] });
  });

  it('returns available:false reason:error on non-404 DaemonError', async () => {
    vi.mocked(callDaemon).mockRejectedValueOnce(
      new DaemonError(500, 'Internal Server Error', 'https://daemon.example.com/v1/tenants/tenant-abc/tsdb/query'),
    );
    const caller = makeCaller(PROVISIONED_BROKER);
    const result = await caller.range(RANGE_INPUT);
    expect(result).toEqual({ available: false, reason: 'error', rows: [] });
  });

  it('returns available:false reason:error on unexpected non-DaemonError throw', async () => {
    vi.mocked(callDaemon).mockRejectedValueOnce(new Error('Network timeout'));
    const caller = makeCaller(PROVISIONED_BROKER);
    const result = await caller.range(RANGE_INPUT);
    expect(result).toEqual({ available: false, reason: 'error', rows: [] });
  });

  it('throws FORBIDDEN when no broker found for the site', async () => {
    const caller = makeCaller(null);
    await expect(caller.range(RANGE_INPUT)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('throws PRECONDITION_FAILED when no daemon instance configured', async () => {
    vi.mocked(resolveInstanceForOrg).mockResolvedValueOnce(null as never);
    const caller = makeCaller(PROVISIONED_BROKER);
    await expect(caller.range(RANGE_INPUT)).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
  });
});
