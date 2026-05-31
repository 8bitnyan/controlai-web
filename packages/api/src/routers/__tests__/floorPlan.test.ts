// TDD: scaffolded in Wave 1 of restructure-site-hierarchy. Router lands in Wave 2.
// Expected: failing/not-found until corresponding router is implemented.
import { describe, expect, it, vi } from 'vitest';
import { floorPlanRouter } from '../floorPlan';

const ORG_ID = 'cmorg000000000000000000001';
const SITE_ID = 'cmsite000000000000000000001';
const FLOOR_PLAN_ID = 'cmfloorplan000000000000001';

function makePrisma() {
  return {
    organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: 'OWNER' }) },
    site: { findUnique: vi.fn().mockResolvedValue({ id: SITE_ID, project: { orgId: ORG_ID } }) },
    floorPlan: {
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      findUnique: vi.fn().mockResolvedValue({ id: FLOOR_PLAN_ID, site: { project: { orgId: ORG_ID } } }),
      findFirst: vi.fn().mockResolvedValue({ id: FLOOR_PLAN_ID, site: { project: { orgId: ORG_ID } } }),
    },
  };
}

function makeCaller(prisma: ReturnType<typeof makePrisma>, userId = 'u1') {
  const now = new Date();
  const ctx = {
    prisma,
    session: { session: { id: 's1', createdAt: now, updatedAt: now, userId, expiresAt: now, token: 't1' }, user: { id: userId, createdAt: now, updatedAt: now, email: `${userId}@example.com`, emailVerified: true, name: userId } },
    userId,
    orgId: ORG_ID,
    orgRole: 'OWNER',
    req: new Request('http://localhost'),
  } as any;
  return floorPlanRouter.createCaller(ctx);
}

describe('floorPlan router', () => {
  it('list({ siteId }) returns floor plans for a site', async () => {
    const p = makePrisma();
    p.floorPlan.findMany.mockResolvedValue([{ id: FLOOR_PLAN_ID }]);
    await expect(makeCaller(p).list({ orgId: ORG_ID, siteId: SITE_ID })).resolves.toEqual([{ id: FLOOR_PLAN_ID }]);
  });

  it('create -> update -> delete round-trip', async () => {
    const p = makePrisma();
    p.floorPlan.create.mockResolvedValue({ id: FLOOR_PLAN_ID, siteId: SITE_ID, name: '1F' });
    p.floorPlan.update.mockResolvedValue({ id: FLOOR_PLAN_ID, name: '1F updated' });
    p.floorPlan.delete.mockResolvedValue({ id: FLOOR_PLAN_ID });

    const created = await makeCaller(p).create({ orgId: ORG_ID, siteId: SITE_ID, name: '1F', kind: 'PLAN' });
    const updated = await makeCaller(p).update({ orgId: ORG_ID, floorPlanId: FLOOR_PLAN_ID, name: '1F updated' });
    const deleted = await makeCaller(p).delete({ orgId: ORG_ID, floorPlanId: FLOOR_PLAN_ID });

    expect(created).toMatchObject({ id: FLOOR_PLAN_ID, name: '1F' });
    expect(updated).toMatchObject({ id: FLOOR_PLAN_ID, name: '1F updated' });
    expect(deleted).toMatchObject({ id: FLOOR_PLAN_ID });
  });

  it('rejects caller without org membership (orgProcedure gate)', async () => {
    const p = makePrisma();
    p.organizationMember.findUnique.mockResolvedValue(null);
    await expect(makeCaller(p, 'u-no-membership').list({ orgId: ORG_ID, siteId: SITE_ID })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
