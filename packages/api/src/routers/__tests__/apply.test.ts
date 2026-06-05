import { describe, expect, it, vi } from 'vitest';
import { synthesizePlan } from '../../lib/apply-planner';
import { executeOp } from '../../lib/apply-executor';
import { DaemonError, callDaemon } from '../../lib/daemon-client';
import { applyRouter } from '../apply';
import { resolveInstanceForOrg } from '../../lib/resolve-instance-for-org';

vi.mock('../../lib/daemon-client', async () => {
  const actual = await vi.importActual<typeof import('../../lib/daemon-client')>('../../lib/daemon-client');
  return { ...actual, callDaemon: vi.fn() };
});

vi.mock('../../lib/resolve-instance-for-org', () => ({
  resolveInstanceForOrg: vi.fn(),
}));

describe('apply §7 ops', () => {
  it('synthesizes setBrokerKind/setRetentionDays/setIngestMode in order', () => {
    const plan = synthesizePlan(
      [
        { id: 'broker-1', type: 'device', data: { deviceTypeId: 'core-generic-broker', kind: 'emqx' } },
        { id: 'ingest-1', type: 'device', data: { deviceTypeId: 'core-generic-ingest', direction: 'bi' } },
        { id: 'tsdb-1', type: 'device', data: { deviceTypeId: 'core-generic-tsdb', retentionDays: '30d' } },
      ],
      [{ id: 'e1', source: 'broker-1', target: 'ingest-1' }, { id: 'e2', source: 'broker-1', target: 'tsdb-1' }],
      { tenants: [{ id: 't1' }], sites: [{ id: 's1', tenantId: 't1', broker: { kind: 'mosquitto' }, ingest: { direction: 'uni' } }] },
      't1',
      [{ canvasNodeId: 'broker-1', controlaiTenantId: 't1', controlaiSiteId: 's1' }],
      new Map([['broker-1', { controlaiTenantId: 't1', controlaiSiteId: 's1' }]]),
    );
    expect(plan.ops.map((o) => o.type)).toEqual(['configureDriver', 'setBrokerKind', 'setIngestMode', 'setRetentionDays']);
  });

  it('plan hash stable for unchanged canvas', () => {
    const nodes = [{ id: 'broker-1', type: 'device', data: { deviceTypeId: 'core-generic-broker', kind: 'mosquitto' } }];
    const daemonState = { tenants: [{ id: 't1' }], sites: [{ id: 's1', tenantId: 't1', broker: { kind: 'mosquitto' } }] };
    const existingSites = [{ canvasNodeId: 'broker-1', controlaiTenantId: 't1', controlaiSiteId: 's1' }];
    const devices = new Map([['broker-1', { controlaiTenantId: 't1', controlaiSiteId: 's1' }]]);
    const a = synthesizePlan(nodes, [], daemonState, 't1', existingSites, devices);
    const b = synthesizePlan(nodes, [], daemonState, 't1', existingSites, devices);
    expect(a.planHash).toBe(b.planHash);
    expect(a.ops).toHaveLength(1);
  });

  it('device binding with controlaiSiteId matching daemon site suppresses createSite', () => {
    // Broker canvas node 'broker-1' has a device row whose bound Broker row
    // has controlaiTenantId='t1', controlaiSiteId='ste_active'. That site
    // exists in daemonState → no createSite should be emitted.
    const plan = synthesizePlan(
      [{ id: 'broker-1', type: 'device', data: { deviceTypeId: 'core-generic-broker', kind: 'mosquitto' } }],
      [],
      { tenants: [{ id: 't1' }], sites: [{ id: 'ste_active', tenantId: 't1', broker: { kind: 'mosquitto' } }] },
      't1',
      [],
      new Map([['broker-1', { controlaiTenantId: 't1', controlaiSiteId: 'ste_active' }]]),
    );
    expect(plan.ops.map((o) => o.type)).not.toContain('createSite');
    expect(plan.ops.map((o) => o.type)).toContain('configureDriver');
  });

  it('existingSite binding (no device binding) with controlaiSiteId in daemonState suppresses createSite', () => {
    // Device binding is absent, but existingSites has a row for this broker node
    // with a daemon site that exists → no createSite.
    const plan = synthesizePlan(
      [{ id: 'broker-1', type: 'device', data: { deviceTypeId: 'core-generic-broker', kind: 'mosquitto' } }],
      [],
      { tenants: [{ id: 't1' }], sites: [{ id: 'ste_active', tenantId: 't1', broker: { kind: 'mosquitto' } }] },
      't1',
      [{ canvasNodeId: 'broker-1', controlaiTenantId: 't1', controlaiSiteId: 'ste_active' }],
      undefined,
    );
    expect(plan.ops.map((o) => o.type)).not.toContain('createSite');
  });

  it('no device binding and no existingSite binding emits createSite', () => {
    // Neither device binding nor existingSite match the broker node → createSite required.
    const plan = synthesizePlan(
      [{ id: 'broker-1', type: 'device', data: { deviceTypeId: 'core-generic-broker', kind: 'mosquitto' } }],
      [],
      { tenants: [{ id: 't1' }], sites: [] },
      't1',
      [],
      undefined,
    );
    expect(plan.ops.map((o) => o.type)).toContain('createSite');
  });

  it('executeOp supports idempotent 409 for new patch ops', async () => {
    vi.mocked(callDaemon).mockRejectedValueOnce(new DaemonError(409, '{}', 'http://x'));
    const out = await executeOp(
      { id: 'o1', type: 'setBrokerKind', description: 'x', path: '/v1/tenants/t1/sites/s1', method: 'PATCH', body: { broker_kind: 'emqx' } } as any,
      { baseURL: 'http://x', bearerTokenEnc: 'enc' },
    );
    expect(out.result.status).toBe('success');
  });

  it('preview throws PRECONDITION_FAILED when resolver returns null', async () => {
    vi.mocked(resolveInstanceForOrg).mockResolvedValueOnce(null as never);
    const caller = applyRouter.createCaller({
      prisma: {
        organizationMember: { findUnique: vi.fn().mockResolvedValue({ userId: 'user1', orgId: 'org1' }) },
        site: { findFirst: vi.fn().mockResolvedValue({ id: 's1' }) },
        nodeConfig: { findFirst: vi.fn().mockResolvedValue({ nodes: [], edges: [] }) },
        broker: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
        device: { findMany: vi.fn().mockResolvedValue([]) },
      },
      orgId: 'org1',
      userId: 'user1',
      session: { user: { id: 'user1' } },
    } as never);

    await expect(caller.preview({ orgId: 'ckaaaaaaaaaaaaaaaaaaaaaaa', siteGroupId: 'ckbbbbbbbbbbbbbbbbbbbbbbb' })).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
    });
  });

  it('preview uses admin-fallback instance for daemon call', async () => {
    vi.mocked(resolveInstanceForOrg).mockResolvedValueOnce({ baseURL: 'https://admin.example.com', bearerTokenEnc: 'enc' } as never);
    vi.mocked(callDaemon).mockResolvedValueOnce([] as never);
    const caller = applyRouter.createCaller({
      prisma: {
        organizationMember: { findUnique: vi.fn().mockResolvedValue({ userId: 'user1', orgId: 'org1' }) },
        site: { findFirst: vi.fn().mockResolvedValue({ id: 's1' }) },
        nodeConfig: { findFirst: vi.fn().mockResolvedValue({ nodes: [], edges: [] }) },
        broker: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
        device: { findMany: vi.fn().mockResolvedValue([]) },
      },
      orgId: 'org1',
      userId: 'user1',
      session: { user: { id: 'user1' } },
    } as never);

    await caller.preview({ orgId: 'ckaaaaaaaaaaaaaaaaaaaaaaa', siteGroupId: 'ckbbbbbbbbbbbbbbbbbbbbbbb' });
    expect(callDaemon).toHaveBeenCalledWith(
      expect.objectContaining({ baseURL: 'https://admin.example.com' }),
      '/v1/tenants',
    );
  });
});
