// TDD: scaffolded in Wave 1 of restructure-site-hierarchy. Router lands in Wave 2.
// Expected: failing/not-found until corresponding router is implemented.
import { describe, expect, it, vi, beforeEach } from 'vitest';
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

const BUILDING_ID = 'cmbuilding000000000000001';
const OTHER_ORG_ID = 'cmorg_other_________________';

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
    building: {
      findUnique: vi.fn().mockResolvedValue({ id: BUILDING_ID, site: { project: { orgId: ORG_ID } } }),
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
      }      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'upload not found' });
  });
});

// ─── setLocation ──────────────────────────────────────────────────────────────

describe('floorPlan router — setLocation', () => {
  it('persists latitude and longitude', async () => {
    const p = makePrisma();
    p.floorPlan.update.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      latitude: 37.5665,
      longitude: 126.978,
    });

    const result = await makeCaller(p).setLocation({
      orgId: ORG_ID,
      floorPlanId: FLOOR_PLAN_ID,
      latitude: 37.5665,
      longitude: 126.978,
    });

    expect(p.floorPlan.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: FLOOR_PLAN_ID },
        data: { latitude: 37.5665, longitude: 126.978 },
      }),
    );
    expect(result).toMatchObject({ latitude: 37.5665, longitude: 126.978 });
  });

  it('clears location when both lat/lng are null', async () => {
    const p = makePrisma();
    p.floorPlan.update.mockResolvedValue({ id: FLOOR_PLAN_ID, latitude: null, longitude: null });

    await makeCaller(p).setLocation({
      orgId: ORG_ID,
      floorPlanId: FLOOR_PLAN_ID,
      latitude: null,
      longitude: null,
    });

    expect(p.floorPlan.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { latitude: null, longitude: null },
      }),
    );
  });

  it('rejects latitude out of range (> 90) with BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        latitude: 91,
        longitude: 0,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects latitude out of range (< -90) with BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        latitude: -91,
        longitude: 0,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects longitude out of range (> 180) with BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        latitude: 0,
        longitude: 181,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects longitude out of range (< -180) with BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        latitude: 0,
        longitude: -181,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects when latitude is null but longitude is a number (both-or-neither)', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        latitude: null,
        longitude: 126.978,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects when longitude is null but latitude is a number (both-or-neither)', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        latitude: 37.5665,
        longitude: null,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects cross-org access with FORBIDDEN', async () => {
    const p = makePrisma();
    // floorPlan belongs to a different org
    p.floorPlan.findUnique.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      site: { project: { orgId: 'cmorg_other_________________' } },
    });

    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        latitude: 37.5665,
        longitude: 126.978,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    expect(p.floorPlan.update).not.toHaveBeenCalled();
  });

  it('accepts boundary values ±90 / ±180', async () => {
    const p = makePrisma();
    p.floorPlan.update.mockResolvedValue({ id: FLOOR_PLAN_ID, latitude: 90, longitude: 180 });

    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        latitude: 90,
        longitude: 180,
      }),
    ).resolves.toBeDefined();

    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        latitude: -90,
        longitude: -180,
      }),
    ).resolves.toBeDefined();
  });
});

// ─── create / update with geo fields ─────────────────────────────────────────

describe('floorPlan router — create/update with geo fields', () => {
  it('create persists latitude and longitude', async () => {
    const p = makePrisma();
    p.floorPlan.create.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      siteId: SITE_ID,
      name: '1F',
      latitude: 37.5665,
      longitude: 126.978,
    });
    p.site.findUnique.mockResolvedValue({ id: SITE_ID, project: { orgId: ORG_ID } });

    const result = await makeCaller(p).create({
      orgId: ORG_ID,
      siteId: SITE_ID,
      name: '1F',
      latitude: 37.5665,
      longitude: 126.978,
    });

    expect(p.floorPlan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ latitude: 37.5665, longitude: 126.978 }),
      }),
    );
    expect(result).toMatchObject({ latitude: 37.5665, longitude: 126.978 });
  });

  it('create with null lat/lng stores nulls', async () => {
    const p = makePrisma();
    p.floorPlan.create.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      siteId: SITE_ID,
      name: '2F',
      latitude: null,
      longitude: null,
    });
    p.site.findUnique.mockResolvedValue({ id: SITE_ID, project: { orgId: ORG_ID } });

    await makeCaller(p).create({
      orgId: ORG_ID,
      siteId: SITE_ID,
      name: '2F',
      latitude: null,
      longitude: null,
    });

    expect(p.floorPlan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ latitude: null, longitude: null }),
      }),
    );
  });

  it('create rejects out-of-range latitude with BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).create({
        orgId: ORG_ID,
        siteId: SITE_ID,
        name: '3F',
        latitude: 100,
        longitude: 0,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('update persists latitude and longitude', async () => {
    const p = makePrisma();
    p.floorPlan.update.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      latitude: 35.1796,
      longitude: 129.0756,
    });

    const result = await makeCaller(p).update({
      orgId: ORG_ID,
      floorPlanId: FLOOR_PLAN_ID,
      latitude: 35.1796,
      longitude: 129.0756,
    });

    expect(p.floorPlan.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ latitude: 35.1796, longitude: 129.0756 }),
      }),
    );
    expect(result).toMatchObject({ latitude: 35.1796, longitude: 129.0756 });
  });

  it('update clears coordinates with null', async () => {
    const p = makePrisma();
    p.floorPlan.update.mockResolvedValue({ id: FLOOR_PLAN_ID, latitude: null, longitude: null });

    await makeCaller(p).update({
      orgId: ORG_ID,
      floorPlanId: FLOOR_PLAN_ID,
      latitude: null,
      longitude: null,
    });

    expect(p.floorPlan.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ latitude: null, longitude: null }),
      }),
    );
  });

  it('update rejects out-of-range longitude with BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).update({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        latitude: 0,
        longitude: 200,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

// ─── replaceImage ─────────────────────────────────────────────────────────────

describe('floorPlan router — replaceImage', () => {
  const OBJECT_KEY = `uploads/staging/orgs/${ORG_ID}/sites/${SITE_ID}/new-image.png`;

  it('persists new imageUrl/imageWidth/imageHeight on the existing row', async () => {
    const { headObject, publicUrlFor } = await import('../../lib/storage/s3');
    (headObject as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ContentLength: 500_000 });
    (publicUrlFor as ReturnType<typeof vi.fn>).mockReturnValueOnce(`https://cdn.example.com/${OBJECT_KEY}`);

    const p = makePrisma();
    p.floorPlan.findUnique.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      siteId: SITE_ID,
      site: { project: { orgId: ORG_ID } },
    });
    p.floorPlan.update.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      imageUrl: `https://cdn.example.com/${OBJECT_KEY}`,
      imageWidth: 2560,
      imageHeight: 1440,
    });

    const result = await makeCaller(p).replaceImage({
      orgId: ORG_ID,
      floorPlanId: FLOOR_PLAN_ID,
      objectKey: OBJECT_KEY,
      imageWidth: 2560,
      imageHeight: 1440,
    });

    expect(p.floorPlan.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: FLOOR_PLAN_ID },
        data: expect.objectContaining({ imageWidth: 2560, imageHeight: 1440 }),
      }),
    );
    expect(result).toMatchObject({ id: FLOOR_PLAN_ID, imageWidth: 2560, imageHeight: 1440 });
  });

  it('rejects cross-org access with FORBIDDEN', async () => {
    const p = makePrisma();
    p.floorPlan.findUnique.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      siteId: SITE_ID,
      site: { project: { orgId: 'cmorg_other_________________' } },
    });

    await expect(
      makeCaller(p).replaceImage({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        objectKey: OBJECT_KEY,
        imageWidth: 1920,
        imageHeight: 1080,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    expect(p.floorPlan.update).not.toHaveBeenCalled();
  });

  it('rejects objectKey for a different site with BAD_REQUEST "object key site mismatch"', async () => {
    const p = makePrisma();
    p.floorPlan.findUnique.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      siteId: SITE_ID,
      site: { project: { orgId: ORG_ID } },
    });

    const wrongSiteKey = `uploads/staging/orgs/${ORG_ID}/sites/cmsite999999999999999999999/evil.png`;
    await expect(
      makeCaller(p).replaceImage({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        objectKey: wrongSiteKey,
        imageWidth: 1920,
        imageHeight: 1080,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'object key site mismatch' });
  });

  it('rejects when headObject returns null with NOT_FOUND "upload not found"', async () => {
    const { headObject } = await import('../../lib/storage/s3');
    (headObject as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);

    const p = makePrisma();
    p.floorPlan.findUnique.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      siteId: SITE_ID,
      site: { project: { orgId: ORG_ID } },
    });

    await expect(
      makeCaller(p).replaceImage({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        objectKey: OBJECT_KEY,
        imageWidth: 1920,
        imageHeight: 1080,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'upload not found' });
  });
});

// ─── setBuildingPin ───────────────────────────────────────────────────────────

describe('floorPlan router — setBuildingPin', () => {
  it('persists pinX and pinY', async () => {
    const p = makePrisma();
    p.floorPlan.update.mockResolvedValue({ id: FLOOR_PLAN_ID, pinX: 45.0, pinY: 55.0 });

    const result = await makeCaller(p).setBuildingPin({
      orgId: ORG_ID,
      floorPlanId: FLOOR_PLAN_ID,
      pinX: 45.0,
      pinY: 55.0,
    });

    expect(p.floorPlan.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { pinX: 45.0, pinY: 55.0 } }),
    );
    expect(result).toMatchObject({ pinX: 45.0, pinY: 55.0 });
  });

  it('clears pin when both are null', async () => {
    const p = makePrisma();
    p.floorPlan.update.mockResolvedValue({ id: FLOOR_PLAN_ID, pinX: null, pinY: null });

    await makeCaller(p).setBuildingPin({
      orgId: ORG_ID,
      floorPlanId: FLOOR_PLAN_ID,
      pinX: null,
      pinY: null,
    });

    expect(p.floorPlan.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { pinX: null, pinY: null } }),
    );
  });

  it('rejects pinX out of range (> 100) → BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).setBuildingPin({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        pinX: 101,
        pinY: 50,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects pinY out of range (< 0) → BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).setBuildingPin({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        pinX: 50,
        pinY: -1,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects when only pinX is set (pinY null) → BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).setBuildingPin({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        pinX: 50,
        pinY: null,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects cross-org floor → FORBIDDEN', async () => {
    const p = makePrisma();
    p.floorPlan.findUnique.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      site: { project: { orgId: OTHER_ORG_ID } },
    });

    await expect(
      makeCaller(p).setBuildingPin({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        pinX: 50,
        pinY: 50,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    expect(p.floorPlan.update).not.toHaveBeenCalled();
  });

  it('accepts boundary values 0 and 100', async () => {
    const p = makePrisma();
    p.floorPlan.update.mockResolvedValue({ id: FLOOR_PLAN_ID, pinX: 0, pinY: 100 });

    await expect(
      makeCaller(p).setBuildingPin({
        orgId: ORG_ID,
        floorPlanId: FLOOR_PLAN_ID,
        pinX: 0,
        pinY: 100,
      }),
    ).resolves.toBeDefined();
  });
});

// ─── buildingId / level pass-through ─────────────────────────────────────────

describe('floorPlan router — buildingId / level pass-through', () => {
  it('create passes buildingId and level to the DB', async () => {
    const p = makePrisma();
    p.floorPlan.create.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      siteId: SITE_ID,
      buildingId: BUILDING_ID,
      level: 2,
      name: '2F',
    });

    const result = await makeCaller(p).create({
      orgId: ORG_ID,
      siteId: SITE_ID,
      name: '2F',
      buildingId: BUILDING_ID,
      level: 2,
    });

    expect(p.floorPlan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ buildingId: BUILDING_ID, level: 2 }),
      }),
    );
    expect(result).toMatchObject({ buildingId: BUILDING_ID, level: 2 });
  });

  it('create with cross-org buildingId → FORBIDDEN', async () => {
    const p = makePrisma();
    p.building.findUnique.mockResolvedValue({
      id: BUILDING_ID,
      site: { project: { orgId: OTHER_ORG_ID } },
    });

    await expect(
      makeCaller(p).create({
        orgId: ORG_ID,
        siteId: SITE_ID,
        name: '2F',
        buildingId: BUILDING_ID,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('create without buildingId stores buildingId=null', async () => {
    const p = makePrisma();
    p.floorPlan.create.mockResolvedValue({ id: FLOOR_PLAN_ID, buildingId: null, siteId: SITE_ID, name: 'Standalone' });

    await makeCaller(p).create({ orgId: ORG_ID, siteId: SITE_ID, name: 'Standalone' });

    expect(p.floorPlan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ buildingId: null }),
      }),
    );
  });

  it('list with buildingId filter passes it to the where clause', async () => {
    const p = makePrisma();
    p.floorPlan.findMany.mockResolvedValue([{ id: FLOOR_PLAN_ID, buildingId: BUILDING_ID }]);

    await makeCaller(p).list({ orgId: ORG_ID, siteId: SITE_ID, buildingId: BUILDING_ID });

    expect(p.floorPlan.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ buildingId: BUILDING_ID }),
      }),
    );
  });

  it('list without buildingId filter does not restrict by building', async () => {
    const p = makePrisma();
    p.floorPlan.findMany.mockResolvedValue([]);

    await makeCaller(p).list({ orgId: ORG_ID, siteId: SITE_ID });

    expect(p.floorPlan.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.not.objectContaining({ buildingId: expect.anything() }),
      }),
    );
  });

  it('confirmUpload passes buildingId and level to the created FloorPlan row', async () => {
    const p = makePrisma();
    p.floorPlan.create.mockResolvedValue({
      id: FLOOR_PLAN_ID,
      siteId: SITE_ID,
      buildingId: BUILDING_ID,
      level: 1,
      name: '1F',
    });

    const OBJECT_KEY = `uploads/staging/orgs/${ORG_ID}/sites/${SITE_ID}/uuid.png`;
    const result = await makeCaller(p).confirmUpload({
      orgId: ORG_ID,
      siteId: SITE_ID,
      name: '1F',
      kind: 'PLAN' as const,
      objectKey: OBJECT_KEY,
      imageWidth: 800,
      imageHeight: 600,
      buildingId: BUILDING_ID,
      level: 1,
    });

    expect(p.floorPlan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ buildingId: BUILDING_ID, level: 1 }),
      }),
    );
    expect(result).toMatchObject({ buildingId: BUILDING_ID, level: 1 });
  });

  it('confirmUpload with cross-org buildingId → FORBIDDEN', async () => {
    const p = makePrisma();
    p.building.findUnique.mockResolvedValue({
      id: BUILDING_ID,
      site: { project: { orgId: OTHER_ORG_ID } },
    });

    const OBJECT_KEY = `uploads/staging/orgs/${ORG_ID}/sites/${SITE_ID}/uuid.png`;
    await expect(
      makeCaller(p).confirmUpload({
        orgId: ORG_ID,
        siteId: SITE_ID,
        name: '1F',
        kind: 'PLAN' as const,
        objectKey: OBJECT_KEY,
        imageWidth: 800,
        imageHeight: 600,
        buildingId: BUILDING_ID,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
