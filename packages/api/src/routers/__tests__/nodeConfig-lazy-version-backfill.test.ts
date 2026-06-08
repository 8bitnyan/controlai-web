import { describe, expect, it } from 'vitest';
import { appRouter } from '../../root';

const makeCaller = (prisma: any) => {
  const now = new Date();
  return appRouter.createCaller({ prisma, orgId: 'cm00000000000000000000001', userId: 'u1', session: { session: { id: 's', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't' }, user: { id: 'u1' } }, req: new Request('http://localhost') } as any);
};

describe('nodeConfig lazy version backfill', () => {
  it('backfills missing version and marks dirty', async () => {
    const prisma: any = {
      organizationMember: { findUnique: async () => ({ role: 'MEMBER' }) },
      site: { findFirst: async () => ({ id: 'cm00000000000000000000002' }) },
      nodeConfig: { findFirst: async () => ({ id: 'nc1', nodes: [{ id: 'n1', data: { deviceTypeId: 'dt-1' } }], edges: [] }) },
      deviceType: { findMany: async () => [{ id: 'dt-1', currentVersion: '1.2' }] },
    };
    const result = await makeCaller(prisma).nodeConfig.load({ orgId: 'cm00000000000000000000001', siteGroupId: 'cm00000000000000000000002' });
    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.isDirty).toBe(true);
    expect((result.nodes as any[])[0].data.deviceTypeVersion).toBe('1.2');
  });

  it('keeps clean when version already present', async () => {
    const prisma: any = {
      organizationMember: { findUnique: async () => ({ role: 'MEMBER' }) },
      site: { findFirst: async () => ({ id: 'cm00000000000000000000002' }) },
      nodeConfig: { findFirst: async () => ({ id: 'nc1', nodes: [{ id: 'n1', data: { deviceTypeId: 'dt-1', deviceTypeVersion: '1.2' } }], edges: [] }) },
      deviceType: { findMany: async () => [] },
    };
    const result = await makeCaller(prisma).nodeConfig.load({ orgId: 'cm00000000000000000000001', siteGroupId: 'cm00000000000000000000002' });
    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.isDirty).toBe(false);
  });
});
