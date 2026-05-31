// TDD: scaffolded in Wave 1 of restructure-site-hierarchy. Router lands in Wave 2.
// Expected: failing/not-found until corresponding router is implemented.
import { describe, expect, it, vi } from 'vitest';
import { projectDashboardRouter } from '../projectDashboard';

const ORG_ID = 'cmorg000000000000000000001';
const PROJECT_ID = 'cmproject00000000000000001';

function makePrisma() {
  return {
    organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: 'OWNER' }) },
    project: { findUnique: vi.fn().mockResolvedValue({ id: PROJECT_ID, orgId: ORG_ID }) },
    projectDashboard: { findUnique: vi.fn(), upsert: vi.fn() },
  };
}

function makeCaller(prisma: ReturnType<typeof makePrisma>) {
  const now = new Date();
  const ctx = { prisma, session: { session: { id: 's1', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't1' }, user: { id: 'u1', createdAt: now, updatedAt: now, email: 'u1@example.com', emailVerified: true, name: 'u1' } }, userId: 'u1', orgId: ORG_ID, orgRole: 'OWNER', req: new Request('http://localhost') } as any;
  return projectDashboardRouter.createCaller(ctx);
}

describe('projectDashboard router', () => {
  it('get returns empty/default when no row exists', async () => {
    const p = makePrisma();
    p.projectDashboard.findUnique.mockResolvedValue(null);
    await expect(makeCaller(p).get({ orgId: ORG_ID, projectId: PROJECT_ID })).resolves.toEqual(expect.objectContaining({ projectId: PROJECT_ID, layout: [] }));
  });

  it('upsert round-trip persists and returns layout', async () => {
    const p = makePrisma();
    const layout = [{ type: 'chart', x: 0, y: 0, w: 4, h: 3 }];
    p.projectDashboard.upsert.mockResolvedValue({ id: 'pd1', projectId: PROJECT_ID, layout });
    await expect(makeCaller(p).upsert({ orgId: ORG_ID, projectId: PROJECT_ID, layout })).resolves.toMatchObject({ projectId: PROJECT_ID, layout });
  });

  it('second upsert overwrites layout', async () => {
    const p = makePrisma();
    const firstLayout = [{ type: 'chart', x: 0, y: 0, w: 4, h: 3 }];
    const secondLayout = [{ type: 'gauge', x: 1, y: 1, w: 2, h: 2 }];
    p.projectDashboard.upsert.mockResolvedValueOnce({ id: 'pd1', projectId: PROJECT_ID, layout: firstLayout }).mockResolvedValueOnce({ id: 'pd1', projectId: PROJECT_ID, layout: secondLayout });

    const caller = makeCaller(p);
    await caller.upsert({ orgId: ORG_ID, projectId: PROJECT_ID, layout: firstLayout });
    const updated = await caller.upsert({ orgId: ORG_ID, projectId: PROJECT_ID, layout: secondLayout });
    expect(updated).toMatchObject({ projectId: PROJECT_ID, layout: secondLayout });
  });
});
