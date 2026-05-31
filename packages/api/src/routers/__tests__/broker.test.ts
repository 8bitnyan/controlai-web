import { describe, expect, it, vi } from 'vitest';
import { appRouter } from '../../root';

vi.mock('../../lib/audit-writer', () => ({ writeAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../lib/get-pool-id', () => ({ getPoolId: vi.fn() }));
vi.mock('../../lib/resolve-broker-chain', () => {
  const fn = vi.fn();
  return { resolveBrokerChain: fn, resolveBrokerChainCached: fn };
});

import { getPoolId } from '../../lib/get-pool-id';
import { resolveBrokerChain } from '../../lib/resolve-broker-chain';

const ORG_ID = 'cmorg000000000000000000001';
const SITE_ID = 'cmsitegroup0000000000000001';

function makePrisma() {
  return {
    organization: { findUnique: vi.fn() },
    organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: 'OWNER' }) },
    broker: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn().mockResolvedValue(2),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
    $transaction: vi.fn(async (fn: any) => fn({ broker: { update: vi.fn().mockResolvedValue({ id: 'leaf', parentBrokerId: null }) } })),
  } as any;
}

function makeCaller(prisma: any) {
  const now = new Date();
  return appRouter.createCaller({
    prisma,
    session: { session: { id: 's', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't' }, user: { id: 'u1' } },
    userId: 'u1',
    orgId: ORG_ID,
    orgRole: 'OWNER',
    req: new Request('http://localhost'),
  } as any);
}

describe('broker router hierarchy', () => {
  it('list returns resolved leaf/root', async () => {
    const p = makePrisma();
    p.broker.findMany.mockResolvedValue([{ id: 'leaf', siteId: SITE_ID, parentBrokerId: 'root' }, { id: 'root', siteId: SITE_ID, parentBrokerId: null }]);
    p.site = { findUnique: vi.fn().mockResolvedValue({ id: SITE_ID, project: { orgId: ORG_ID } }) };
    vi.mocked(resolveBrokerChain as any)
      .mockResolvedValueOnce({ id: 'leaf', siteId: SITE_ID, parentBrokerId: 'root', endpoint: 'mqtts://x:8883', mqttCert: 'c', mqttKey: 'k', controlaiTenantId: 't', controlaiSiteId: 's', tlsServername: 'tls', brokerKind: 'MOSQUITTO', ingestDirection: 'BI', throughputTier: 'MID', retentionPeriod: '30d', isDefault: true })
      .mockResolvedValueOnce({ id: 'root', siteId: SITE_ID, parentBrokerId: null, endpoint: 'mqtts://x:8883', mqttCert: 'c2', mqttKey: 'k2', controlaiTenantId: 't2', controlaiSiteId: 's2', tlsServername: 'tls2', brokerKind: 'MOSQUITTO', ingestDirection: 'BI', throughputTier: 'MID', retentionPeriod: '30d', isDefault: false });
    const out = await makeCaller(p).broker.list({ orgId: ORG_ID, siteGroupId: SITE_ID });
    expect(out[0]?.controlaiTenantId).toBe('t');
    expect(out[1]?.controlaiTenantId).toBe('t2');
  });

  it('fork success snapshots identity and clears parent', async () => {
    const p = makePrisma();
    p.broker.findUnique.mockResolvedValue({ id: 'leaf', parentBrokerId: 'root', isSystemRoot: false, site: { project: { orgId: ORG_ID } } });
    vi.mocked(resolveBrokerChain as any).mockResolvedValue({ mqttCert: 'c', mqttKey: 'k', tlsServername: 'tls', controlaiTenantId: 't', controlaiSiteId: 's' });
    const result = await makeCaller(p).broker.fork({ brokerId: 'leaf', orgId: ORG_ID });
    expect(p.$transaction).toHaveBeenCalledOnce();
    expect(result.requiresApply).toBe(true);
    expect(result.broker.parentBrokerId).toBeNull();
  });

  it('getPoolId returns pool id for leaf', async () => {
    const p = makePrisma();
    vi.mocked(getPoolId as any).mockResolvedValue('root-broker');

    const result = await makeCaller(p).broker.getPoolId({ orgId: ORG_ID, brokerId: 'leaf-broker' });

    expect(result).toBe('root-broker');
    expect(getPoolId).toHaveBeenCalledWith('leaf-broker', p);
  });

  it('getPoolId returns own id for system-root broker', async () => {
    const p = makePrisma();
    vi.mocked(getPoolId as any).mockResolvedValue('system-root');

    const result = await makeCaller(p).broker.getPoolId({ orgId: ORG_ID, brokerId: 'system-root' });

    expect(result).toBe('system-root');
  });

  it('getPoolId returns null for missing broker', async () => {
    const p = makePrisma();
    vi.mocked(getPoolId as any).mockResolvedValue(null);

    const result = await makeCaller(p).broker.getPoolId({ orgId: ORG_ID, brokerId: 'missing-broker' });

    expect(result).toBeNull();
  });

  it('fork rejects root or standalone leaf', async () => {
    const p = makePrisma();
    p.broker.findUnique.mockResolvedValue({ id: 'b1', parentBrokerId: null, isSystemRoot: true, site: { project: { orgId: ORG_ID } } });
    await expect(makeCaller(p).broker.fork({ brokerId: 'b1', orgId: ORG_ID })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('create defaults parentBrokerId to system root for non-admin org', async () => {
    const p = makePrisma();
    p.site = { findUnique: vi.fn().mockResolvedValue({ id: SITE_ID, project: { orgId: ORG_ID } }) };
    p.organization.findUnique.mockResolvedValue({ isSystemAdmin: false });
    p.broker.findFirst.mockResolvedValue({ id: 'root-broker' });
    p.broker.create.mockResolvedValue({ id: 'new-broker' });

    await makeCaller(p).broker.create({ orgId: ORG_ID, siteGroupId: SITE_ID, name: 'Leaf A' } as any);

    expect(p.broker.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ parentBrokerId: 'root-broker' }),
      }),
    );
  });

  it('create keeps null parentBrokerId for admin org', async () => {
    const p = makePrisma();
    p.site = { findUnique: vi.fn().mockResolvedValue({ id: SITE_ID, project: { orgId: ORG_ID } }) };
    p.organization.findUnique.mockResolvedValue({ isSystemAdmin: true });
    p.broker.create.mockResolvedValue({ id: 'new-broker' });

    await makeCaller(p).broker.create({ orgId: ORG_ID, siteGroupId: SITE_ID, name: 'Leaf B' } as any);

    expect(p.broker.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ parentBrokerId: undefined }),
      }),
    );
  });

  it('create throws PRECONDITION_FAILED when non-admin org has no system root', async () => {
    const p = makePrisma();
    p.site = { findUnique: vi.fn().mockResolvedValue({ id: SITE_ID, project: { orgId: ORG_ID } }) };
    p.organization.findUnique.mockResolvedValue({ isSystemAdmin: false });
    p.broker.findFirst.mockResolvedValue(null);

    await expect(makeCaller(p).broker.create({ orgId: ORG_ID, siteGroupId: SITE_ID, name: 'Leaf C' } as any)).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message:
        'Admin daemon not configured. Set DEFAULT_DAEMON_BASE_URL and DEFAULT_DAEMON_BEARER_TOKEN environment variables and restart the server.',
    });
  });

  it('create does not override explicit parentBrokerId for non-admin org', async () => {
    const p = makePrisma();
    p.site = { findUnique: vi.fn().mockResolvedValue({ id: SITE_ID, project: { orgId: ORG_ID } }) };
    p.organization.findUnique.mockResolvedValue({ isSystemAdmin: false });
    p.broker.create.mockResolvedValue({ id: 'new-broker' });

    await makeCaller(p).broker.create({ orgId: ORG_ID, siteGroupId: SITE_ID, name: 'Leaf D', parentBrokerId: 'explicit-parent' } as any);

    expect(p.broker.findFirst).not.toHaveBeenCalled();
    expect(p.broker.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ parentBrokerId: 'explicit-parent' }),
      }),
    );
  });

  it('update rejects cycle', async () => {
    const p = makePrisma();
    p.broker.findUnique.mockResolvedValueOnce({ id: 'a', site: { project: { orgId: ORG_ID } } }).mockResolvedValueOnce({ id: 'a', parentBrokerId: null });
    await expect(makeCaller(p).broker.update({ orgId: ORG_ID, siteId: 'cmsite00000000000000000001', parentBrokerId: 'cmsite00000000000000000001' } as any)).rejects.toMatchObject({ message: '순환 참조는 허용되지 않습니다' });
  });

  it('update rejects depth violation', async () => {
    const p = makePrisma();
    p.broker.findUnique
      .mockResolvedValueOnce({ id: 'leaf', site: { project: { orgId: ORG_ID } } })
      .mockResolvedValueOnce({ id: 'p1', parentBrokerId: 'p2' })
      .mockResolvedValueOnce({ id: 'p2', parentBrokerId: null });
    await expect(makeCaller(p).broker.update({ orgId: ORG_ID, siteId: 'cmsite00000000000000000002', parentBrokerId: 'cmsite00000000000000000003' } as any)).rejects.toMatchObject({ message: '계층 깊이 제한을 초과했습니다' });
  });

  it('delete rejects system root', async () => {
    const p = makePrisma();
    p.broker.findUnique.mockResolvedValue({ id: 'r', isSystemRoot: true, controlaiTenantId: null, site: { project: { orgId: ORG_ID } } });
    await expect(makeCaller(p).broker.delete({ orgId: ORG_ID, siteId: 'cmsite00000000000000000004' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
