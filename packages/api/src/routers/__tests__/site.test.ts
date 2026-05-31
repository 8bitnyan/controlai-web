import { TRPCError } from '@trpc/server';
import { describe, expect, it, vi } from 'vitest';
import { siteRouter } from '../site';

const ORG_ID = 'cmorg000000000000000000001';
const PROJECT_ID = 'cmproject00000000000000001';
const ROOT_ID = 'cmsite000000000000000000001';

function makePrisma() {
  const tx = {
    project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID, orgId: ORG_ID }) },
    site: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    broker: { findFirst: vi.fn(), create: vi.fn() },
  };

  return {
    organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: 'OWNER' }) },
    auditLog: { create: vi.fn().mockResolvedValue({ id: 'audit1' }) },
    site: tx.site,
    $transaction: vi.fn(async (cb: any) => cb(tx)),
    __tx: tx,
  } as any;
}

function makeCaller(prisma: any) {
  const now = new Date();
  const ctx = { prisma, session: { session: { id: 's1', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't1' }, user: { id: 'u1', createdAt: now, updatedAt: now, email: 'u1@example.com', emailVerified: true, name: 'u1' } }, userId: 'u1', orgId: ORG_ID, orgRole: 'OWNER', req: new Request('http://localhost') } as any;
  return siteRouter.createCaller(ctx);
}

describe('site router', () => {
  it('root site create triggers auto-broker creation', async () => {
    const p = makePrisma();
    p.__tx.site.create.mockResolvedValue({ id: ROOT_ID, projectId: PROJECT_ID, parentSiteId: null, name: 'root' });
    p.__tx.broker.findFirst.mockResolvedValue({ id: 'cmrootbroker00000000000001', brokerKind: 'MOSQUITTO', ingestDirection: 'BI', throughputTier: 'MID', retentionPeriod: '1d' });
    p.__tx.broker.create.mockResolvedValue({ id: 'cmleafbroker00000000000001' });

    await makeCaller(p).create({ orgId: ORG_ID, projectId: PROJECT_ID, name: 'root', parentSiteId: null });

    expect(p.__tx.broker.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ siteId: ROOT_ID, isDefault: true, name: '기본 브로커' }) }));
  });

  it('sub-site create does not auto-create broker', async () => {
    const p = makePrisma();
    p.__tx.site.findUnique.mockResolvedValue({ id: 'cmparentsite0000000000001', projectId: PROJECT_ID });
    p.__tx.site.create.mockResolvedValue({ id: 'cmsubsite0000000000000001', projectId: PROJECT_ID, parentSiteId: 'cmparentsite0000000000001', name: 'sub' });

    await makeCaller(p).create({ orgId: ORG_ID, projectId: PROJECT_ID, name: 'sub', parentSiteId: 'cmparentsite0000000000001' });

    expect(p.__tx.broker.create).not.toHaveBeenCalled();
  });

  it('create transaction rolls back when broker insert fails', async () => {
    const p = makePrisma();
    p.__tx.site.create.mockResolvedValue({ id: ROOT_ID, projectId: PROJECT_ID, parentSiteId: null, name: 'root' });
    p.__tx.broker.findFirst.mockResolvedValue({ id: 'cmrootbroker00000000000001' });
    p.__tx.broker.create.mockRejectedValue(new Error('broker insert failed'));

    await expect(makeCaller(p).create({ orgId: ORG_ID, projectId: PROJECT_ID, name: 'root', parentSiteId: null })).rejects.toThrow('broker insert failed');
  });

  it('site.update rejects cycle parent assignment', async () => {
    const p = makePrisma();
    p.site.findUnique
      .mockResolvedValueOnce({ id: 'cmsitea00000000000000001', project: { orgId: ORG_ID }, projectId: PROJECT_ID })
      .mockResolvedValueOnce({ id: 'cmsiteb00000000000000001', projectId: PROJECT_ID, parentSiteId: 'cmsitea00000000000000001' })
      .mockResolvedValueOnce({ id: 'cmsitea00000000000000001', projectId: PROJECT_ID, parentSiteId: null });

    await expect(makeCaller(p).update({ orgId: ORG_ID, siteGroupId: 'cmsitea00000000000000001', parentSiteId: 'cmsiteb00000000000000001' })).rejects.toThrow('순환 참조는 허용되지 않습니다');
  });

  it('site.update rejects depth violation', async () => {
    const p = makePrisma();
    p.site.findUnique
      .mockResolvedValueOnce({ id: 'cma0000000000000000000001', project: { orgId: ORG_ID }, projectId: PROJECT_ID })
      .mockResolvedValueOnce({ id: 'cmb0000000000000000000001', projectId: PROJECT_ID, parentSiteId: 'cmc0000000000000000000001' })
      .mockResolvedValueOnce({ id: 'cmc0000000000000000000001', projectId: PROJECT_ID, parentSiteId: 'cmd0000000000000000000001' })
      .mockResolvedValueOnce({ id: 'cmd0000000000000000000001', projectId: PROJECT_ID, parentSiteId: null });

    await expect(makeCaller(p).update({ orgId: ORG_ID, siteGroupId: 'cma0000000000000000000001', parentSiteId: 'cmb0000000000000000000001' })).rejects.toThrow('계층 깊이 제한을 초과했습니다');
  });

  it('site.update accepts valid parent change', async () => {
    const p = makePrisma();
    p.site.findUnique
      .mockResolvedValueOnce({ id: 'cma0000000000000000000001', project: { orgId: ORG_ID }, projectId: PROJECT_ID })
      .mockResolvedValueOnce({ id: 'cmb0000000000000000000001', projectId: PROJECT_ID, parentSiteId: null });
    p.site.update.mockResolvedValue({ id: 'cma0000000000000000000001', name: 'updated' });

    const result = await makeCaller(p).update({ orgId: ORG_ID, siteGroupId: 'cma0000000000000000000001', parentSiteId: 'cmb0000000000000000000001', name: 'updated' });
    expect(result.siteGroupId).toBe('cma0000000000000000000001');
  });
});
