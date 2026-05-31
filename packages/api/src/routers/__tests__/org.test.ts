import { describe, expect, it, vi } from 'vitest';
import { appRouter } from '../../root';

const ORG_ID = 'cmorg000000000000000000001';

function makePrisma() {
  return {
    organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: 'OWNER' }), count: vi.fn().mockResolvedValue(0) },
    organization: {
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: ORG_ID, name: 'My Org', slug: 'my-org' }),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
    controlaiInstance: { create: vi.fn() },
  };
}

function makeCaller(prisma: ReturnType<typeof makePrisma>) {
  const now = new Date();
  const ctx = { prisma, session: { session: { id: 's1', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't1' }, user: { id: 'u1', createdAt: now, updatedAt: now, email: 'u1@example.com', emailVerified: true, name: 'u1' } }, userId: 'u1', orgId: null, orgRole: null, req: new Request('http://localhost') } as any;
  return appRouter.createCaller(ctx);
}

describe('org router', () => {
  it('create does not bootstrap default instance', async () => {
    const p = makePrisma();
    await expect(makeCaller(p).org.create({ name: 'My Org', slug: 'my-org' })).resolves.toMatchObject({ id: ORG_ID, slug: 'my-org' });
    expect(p.controlaiInstance.create).not.toHaveBeenCalled();
  });
});
