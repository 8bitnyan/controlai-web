// TDD: scaffolded in Wave 1 of restructure-site-hierarchy. Router lands in Wave 2.
// Expected: failing/not-found until corresponding router is implemented.
import { describe, expect, it, vi } from 'vitest';
import { floorPlanRouter } from '../floorPlan';

vi.mock('../../lib/storage/s3', () => ({
  getS3Client: vi.fn(),
  _resetS3ClientForTest: vi.fn(),
  buildFloorPlanObjectKey: vi.fn().mockReturnValue('uploads/staging/orgs/cmorg000000000000000000001/sites/cmsite000000000000000000001/uuid.png'),
  presignPutObject: vi.fn().mockResolvedValue('https://s3.example.com/presigned'),
  headObject: vi.fn().mockResolvedValue({ ContentLength: 5_000_000 }),
  publicUrlFor: vi.fn().mockReturnValue('https://cdn.example.com/uploads/staging/orgs/cmorg000000000000000000001/sites/cmsite000000000000000000001/uuid.png'),
}));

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

describe('floorPlan router — upload procedures', () => {
  it('requestUpload happy-path 5MB PNG returns uploadUrl + objectKey + expiresInSeconds', async () => {
    const p = makePrisma();
    const result = await makeCaller(p).requestUpload({
      orgId: ORG_ID,
      siteId: SITE_ID,
      contentType: 'image/png',
      sizeBytes: 5 * 1024 * 1024,
    });
    expect(result).toMatchObject({
      uploadUrl: 'https://s3.example.com/presigned',
      objectKey: expect.stringContaining('uploads/staging/orgs/'),
      expiresInSeconds: 300,
    });
  });

  it('requestUpload with unsupported contentType → BAD_REQUEST', async () => {
    const p = makePrisma();
    // zod enum rejects 'application/pdf' at input parse stage → BAD_REQUEST
    await expect(
      makeCaller(p).requestUpload({
        orgId: ORG_ID,
        siteId: SITE_ID,
        contentType: 'application/pdf' as 'image/png',
        sizeBytes: 1_000_000,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('requestUpload with sizeBytes > 20MB → BAD_REQUEST', async () => {
    const p = makePrisma();
    // zod .max() rejects oversized values at input parse stage → BAD_REQUEST
    await expect(
      makeCaller(p).requestUpload({
        orgId: ORG_ID,
        siteId: SITE_ID,
        contentType: 'image/png',
        sizeBytes: 25_000_000,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('requestUpload with non-org-member → FORBIDDEN', async () => {
    const p = makePrisma();
    p.organizationMember.findUnique.mockResolvedValue(null);
    await expect(
      makeCaller(p, 'u-no-membership').requestUpload({
        orgId: ORG_ID,
        siteId: SITE_ID,
        contentType: 'image/png',
        sizeBytes: 1_000_000,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('confirmUpload happy-path creates FloorPlan row and returns it', async () => {
    const { headObject } = await import('../../lib/storage/s3');
    (headObject as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ContentLength: 500_000 });

    const p = makePrisma();
    const expectedRow = {
      id: FLOOR_PLAN_ID,
      siteId: SITE_ID,
      name: 'Level 1',
      kind: 'PLAN',
      imageUrl: 'https://cdn.example.com/uploads/staging/orgs/cmorg000000000000000000001/sites/cmsite000000000000000000001/uuid.png',
      imageWidth: 1920,
      imageHeight: 1080,
    };
    p.floorPlan.create.mockResolvedValue(expectedRow);

    const result = await makeCaller(p).confirmUpload({
      orgId: ORG_ID,
      siteId: SITE_ID,
      name: 'Level 1',
      kind: 'PLAN',
      objectKey: `uploads/staging/orgs/${ORG_ID}/sites/${SITE_ID}/uuid.png`,
      imageWidth: 1920,
      imageHeight: 1080,
    });

    expect(p.floorPlan.create).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ id: FLOOR_PLAN_ID, name: 'Level 1' });
  });

  it('confirmUpload with cross-site objectKey → BAD_REQUEST "object key site mismatch"', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).confirmUpload({
        orgId: ORG_ID,
        siteId: SITE_ID,
        name: 'Level 1',
        kind: 'PLAN',
        objectKey: `uploads/staging/orgs/${ORG_ID}/sites/cmsite999999999999999999999/evil.png`,
        imageWidth: 1920,
        imageHeight: 1080,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'object key site mismatch' });
  });

  it('confirmUpload when S3 HEAD returns null → NOT_FOUND "upload not found"', async () => {
    const { headObject } = await import('../../lib/storage/s3');
    (headObject as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);

    const p = makePrisma();
    await expect(
      makeCaller(p).confirmUpload({
        orgId: ORG_ID,
        siteId: SITE_ID,
        name: 'Level 1',
        kind: 'PLAN',
        objectKey: `uploads/staging/orgs/${ORG_ID}/sites/${SITE_ID}/uuid.png`,
        imageWidth: 1920,
        imageHeight: 1080,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'upload not found' });
  });
});
