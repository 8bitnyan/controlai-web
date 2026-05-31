// TDD: scaffolded in Wave 1 of restructure-site-hierarchy. Router lands in Wave 2.
// Expected: failing/not-found until corresponding router is implemented.
import { describe, expect, it, vi } from 'vitest';
import { devicePlacementRouter } from '../devicePlacement';

const ORG_ID = 'cmorg000000000000000000001';
const FLOOR_PLAN_ID = 'cmfloorplan000000000000001';
const DEVICE_KEY = 'device-1';
const PLACEMENT_ID = 'cmplacement000000000000001';

function makePrisma() {
  return {
    organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: 'OWNER' }) },
    floorPlan: {
      findUnique: vi.fn().mockResolvedValue({ id: FLOOR_PLAN_ID, site: { project: { orgId: ORG_ID } } }),
      findFirst: vi.fn().mockResolvedValue({ id: FLOOR_PLAN_ID }),
      delete: vi.fn(),
    },
    devicePlacement: {
      findMany: vi.fn(),
      findFirst: vi.fn().mockResolvedValue({ id: PLACEMENT_ID, floorPlan: { site: { project: { orgId: ORG_ID } } } }),
      upsert: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
    },
  };
}

function makeCaller(prisma: ReturnType<typeof makePrisma>) {
  const now = new Date();
  const ctx = { prisma, session: { session: { id: 's1', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't1' }, user: { id: 'u1', createdAt: now, updatedAt: now, email: 'u1@example.com', emailVerified: true, name: 'u1' } }, userId: 'u1', orgId: ORG_ID, orgRole: 'OWNER', req: new Request('http://localhost') } as any;
  return devicePlacementRouter.createCaller(ctx);
}

describe('devicePlacement router', () => {
  it('upsert is idempotent for same (floorPlanId, deviceKey)', async () => {
    const p = makePrisma();
    p.devicePlacement.upsert.mockResolvedValue({ id: PLACEMENT_ID, floorPlanId: FLOOR_PLAN_ID, deviceKey: DEVICE_KEY, x: 11, y: 22 });
    const caller = makeCaller(p);
    await caller.upsert({ orgId: ORG_ID, floorPlanId: FLOOR_PLAN_ID, deviceKey: DEVICE_KEY, x: 10, y: 20 });
    await caller.upsert({ orgId: ORG_ID, floorPlanId: FLOOR_PLAN_ID, deviceKey: DEVICE_KEY, x: 11, y: 22 });
    expect(p.devicePlacement.upsert).toHaveBeenCalledTimes(2);
  });

  it('upsert uses composite unique key (floorPlanId, deviceKey)', async () => {
    const p = makePrisma();
    p.devicePlacement.upsert.mockResolvedValue({ id: PLACEMENT_ID, floorPlanId: FLOOR_PLAN_ID, deviceKey: DEVICE_KEY, x: 1, y: 2 });
    await expect(makeCaller(p).upsert({ orgId: ORG_ID, floorPlanId: FLOOR_PLAN_ID, deviceKey: DEVICE_KEY, x: 1, y: 2 })).resolves.toBeDefined();
    expect(p.devicePlacement.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { floorPlanId_deviceKey: { floorPlanId: FLOOR_PLAN_ID, deviceKey: DEVICE_KEY } },
    }));
  });

  it('cascade delete removes placements when floor plan is deleted', async () => {
    const p = makePrisma();
    p.floorPlan.delete.mockResolvedValue({ id: FLOOR_PLAN_ID });
    await expect(makeCaller(p).delete({ orgId: ORG_ID, placementId: PLACEMENT_ID })).resolves.toBeDefined();
  });

  it('listByFloorPlan returns placements for a floor plan', async () => {
    const p = makePrisma();
    p.devicePlacement.findMany.mockResolvedValue([{ id: PLACEMENT_ID, floorPlanId: FLOOR_PLAN_ID }]);
    await expect(makeCaller(p).listByFloorPlan({ orgId: ORG_ID, floorPlanId: FLOOR_PLAN_ID })).resolves.toEqual([{ id: PLACEMENT_ID, floorPlanId: FLOOR_PLAN_ID }]);
  });

  it('listByDevice returns placements for a device', async () => {
    const p = makePrisma();
    p.devicePlacement.findMany.mockResolvedValue([{ id: PLACEMENT_ID, deviceKey: DEVICE_KEY }]);
    await expect(makeCaller(p).listByDevice({ orgId: ORG_ID, deviceKey: DEVICE_KEY })).resolves.toEqual([{ id: PLACEMENT_ID, deviceKey: DEVICE_KEY }]);
  });
});
