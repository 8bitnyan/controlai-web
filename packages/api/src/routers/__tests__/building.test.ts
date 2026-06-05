import { describe, expect, it, vi, beforeEach } from 'vitest';
import { buildingRouter } from '../building';

vi.mock('../../lib/storage/s3', () => ({
  getS3Client: vi.fn(),
  _resetS3ClientForTest: vi.fn(),
  buildBuildingObjectKey: vi
    .fn()
    .mockReturnValue(
      'uploads/staging/orgs/cmorg000000000000000000001/buildings/cmbuilding000000000000001/uuid.png',
    ),
  presignPutObject: vi.fn().mockResolvedValue('https://s3.example.com/presigned'),
  headObject: vi.fn().mockResolvedValue({ ContentLength: 5_000_000 }),
  publicUrlFor: vi
    .fn()
    .mockReturnValue(
      'https://cdn.example.com/uploads/staging/orgs/cmorg000000000000000000001/buildings/cmbuilding000000000000001/uuid.png',
    ),
}));

const ORG_ID = 'cmorg000000000000000000001';
const SITE_ID = 'cmsite000000000000000000001';
const BUILDING_ID = 'cmbuilding000000000000001';
const OTHER_ORG_ID = 'cmorg000000000000000000002';

const BUILDING_ROW = {
  id: BUILDING_ID,
  siteId: SITE_ID,
  name: 'Building A',
  imageUrl: null,
  imageWidth: null,
  imageHeight: null,
  latitude: null,
  longitude: null,
  site: { project: { orgId: ORG_ID } },
};

function makePrisma(orgOverride?: string) {
  const orgId = orgOverride ?? ORG_ID;
  return {
    organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: 'OWNER' }) },
    site: {
      findUnique: vi.fn().mockResolvedValue({ id: SITE_ID, project: { orgId } }),
    },
    building: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue({ ...BUILDING_ROW, site: { project: { orgId } } }),
      create: vi.fn().mockResolvedValue(BUILDING_ROW),
      update: vi.fn().mockResolvedValue(BUILDING_ROW),
      delete: vi.fn().mockResolvedValue(BUILDING_ROW),
    },
    floorPlan: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
}

function makeCaller(prisma: ReturnType<typeof makePrisma>, callerOrgId = ORG_ID) {
  const now = new Date();
  const ctx = {
    prisma,
    session: {
      session: { id: 's1', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't1' },
      user: { id: 'u1', createdAt: now, updatedAt: now, email: 'u1@example.com', emailVerified: true, name: 'u1' },
    },
    userId: 'u1',
    orgId: callerOrgId,
    orgRole: 'OWNER',
    req: new Request('http://localhost'),
  } as any;
  return buildingRouter.createCaller(ctx);
}

// ─── CRUD ─────────────────────────────────────────────────────────────────────

describe('building router — CRUD', () => {
  it('list returns buildings for a site', async () => {
    const p = makePrisma();
    const buildings = [{ ...BUILDING_ROW, floorPlans: [] }];
    p.building.findMany.mockResolvedValue(buildings);
    const result = await makeCaller(p).list({ orgId: ORG_ID, siteId: SITE_ID });
    expect(result).toEqual(buildings);
    expect(p.building.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { siteId: SITE_ID } }),
    );
  });

  it('list rejects cross-org access with FORBIDDEN', async () => {
    const p = makePrisma();
    p.site.findUnique.mockResolvedValue({ id: SITE_ID, project: { orgId: OTHER_ORG_ID } });
    await expect(makeCaller(p).list({ orgId: ORG_ID, siteId: SITE_ID })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('get returns a single building with floorPlans', async () => {
    const p = makePrisma();
    const building = { ...BUILDING_ROW, floorPlans: [] };
    p.building.findUnique.mockResolvedValue(building);
    const result = await makeCaller(p).get({ orgId: ORG_ID, buildingId: BUILDING_ID });
    // findUnique called at least once (guard + get)
    expect(p.building.findUnique).toHaveBeenCalled();
    expect(result).toMatchObject({ id: BUILDING_ID });
  });

  it('create returns the new building row', async () => {
    const p = makePrisma();
    p.building.create.mockResolvedValue({ ...BUILDING_ROW, name: 'Building A' });
    const result = await makeCaller(p).create({ orgId: ORG_ID, siteId: SITE_ID, name: 'Building A' });
    expect(result).toMatchObject({ name: 'Building A' });
    expect(p.building.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ siteId: SITE_ID, name: 'Building A' }) }),
    );
  });

  it('create rejects when site belongs to different org → FORBIDDEN', async () => {
    const p = makePrisma();
    p.site.findUnique.mockResolvedValue({ id: SITE_ID, project: { orgId: OTHER_ORG_ID } });
    await expect(
      makeCaller(p).create({ orgId: ORG_ID, siteId: SITE_ID, name: 'X' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('update changes the building name', async () => {
    const p = makePrisma();
    p.building.update.mockResolvedValue({ ...BUILDING_ROW, name: 'Renamed' });
    const result = await makeCaller(p).update({ orgId: ORG_ID, buildingId: BUILDING_ID, name: 'Renamed' });
    expect(result).toMatchObject({ name: 'Renamed' });
  });

  it('update rejects cross-org building → FORBIDDEN', async () => {
    const p = makePrisma();
    p.building.findUnique.mockResolvedValue({ ...BUILDING_ROW, site: { project: { orgId: OTHER_ORG_ID } } });
    await expect(
      makeCaller(p).update({ orgId: ORG_ID, buildingId: BUILDING_ID, name: 'X' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('delete removes the building row', async () => {
    const p = makePrisma();
    p.building.delete.mockResolvedValue({ id: BUILDING_ID });
    const result = await makeCaller(p).delete({ orgId: ORG_ID, buildingId: BUILDING_ID });
    expect(result).toMatchObject({ id: BUILDING_ID });
  });

  it('delete orphans floors via onDelete:SetNull — router does NOT delete or update FloorPlan rows', async () => {
    // The FK `building Building? @relation(... onDelete: SetNull)` on FloorPlan ensures the
    // DB sets buildingId=null automatically. The router must not manually delete or updateMany
    // floor plan rows — doing so would be both redundant and error-prone.
    const p = makePrisma();
    // Simulate a building that has two floors
    p.building.findUnique.mockResolvedValue({
      ...BUILDING_ROW,
      site: { project: { orgId: ORG_ID } },
      floorPlans: [
        { id: 'fp-1', buildingId: BUILDING_ID },
        { id: 'fp-2', buildingId: BUILDING_ID },
      ],
    });
    p.building.delete.mockResolvedValue({ id: BUILDING_ID });
    // Extend the prisma mock with a floorPlan repo that would reveal accidental calls
    const fpDelete = vi.fn();
    const fpUpdateMany = vi.fn();
    (p as any).floorPlan = {
      ...(p as any).floorPlan,
      delete: fpDelete,
      updateMany: fpUpdateMany,
    };

    await makeCaller(p as any).delete({ orgId: ORG_ID, buildingId: BUILDING_ID });

    expect(p.building.delete).toHaveBeenCalledWith({ where: { id: BUILDING_ID } });
    // The router must NOT touch floor plan rows — cascade is at the DB layer
    expect(fpDelete).not.toHaveBeenCalled();
    expect(fpUpdateMany).not.toHaveBeenCalled();
  });

  it('delete rejects cross-org building → FORBIDDEN', async () => {
    const p = makePrisma();
    p.building.findUnique.mockResolvedValue({ ...BUILDING_ROW, site: { project: { orgId: OTHER_ORG_ID } } });
    await expect(
      makeCaller(p).delete({ orgId: ORG_ID, buildingId: BUILDING_ID }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

// ─── setLocation ──────────────────────────────────────────────────────────────

describe('building router — setLocation', () => {
  it('places a building pin with valid coordinates', async () => {
    const p = makePrisma();
    const updated = { ...BUILDING_ROW, latitude: 37.5665, longitude: 126.978 };
    p.building.update.mockResolvedValue(updated);
    const result = await makeCaller(p).setLocation({
      orgId: ORG_ID,
      buildingId: BUILDING_ID,
      latitude: 37.5665,
      longitude: 126.978,
    });
    expect(result).toMatchObject({ latitude: 37.5665, longitude: 126.978 });
  });

  it('clears a building pin when lat/lng are both null', async () => {
    const p = makePrisma();
    p.building.update.mockResolvedValue({ ...BUILDING_ROW, latitude: null, longitude: null });
    const result = await makeCaller(p).setLocation({
      orgId: ORG_ID,
      buildingId: BUILDING_ID,
      latitude: null,
      longitude: null,
    });
    expect(result.latitude).toBeNull();
    expect(result.longitude).toBeNull();
  });

  it('rejects latitude out of range → BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        buildingId: BUILDING_ID,
        latitude: 91,
        longitude: 0,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects longitude out of range → BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        buildingId: BUILDING_ID,
        latitude: 0,
        longitude: 181,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects when only latitude is set (longitude null) → BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        buildingId: BUILDING_ID,
        latitude: 37.5,
        longitude: null,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects cross-org building → FORBIDDEN', async () => {
    const p = makePrisma();
    p.building.findUnique.mockResolvedValue({ ...BUILDING_ROW, site: { project: { orgId: OTHER_ORG_ID } } });
    await expect(
      makeCaller(p).setLocation({
        orgId: ORG_ID,
        buildingId: BUILDING_ID,
        latitude: 0,
        longitude: 0,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

// ─── Upload protocol ──────────────────────────────────────────────────────────

describe('building router — upload', () => {
  it('requestUpload returns presigned URL with correct prefix', async () => {
    const p = makePrisma();
    const result = await makeCaller(p).requestUpload({
      orgId: ORG_ID,
      buildingId: BUILDING_ID,
      contentType: 'image/png',
      sizeBytes: 5 * 1024 * 1024,
    });
    expect(result).toMatchObject({
      uploadUrl: 'https://s3.example.com/presigned',
      objectKey: expect.stringContaining('uploads/staging/orgs/'),
      expiresInSeconds: 300,
    });
  });

  it('requestUpload rejects cross-org building → FORBIDDEN', async () => {
    const p = makePrisma();
    p.building.findUnique.mockResolvedValue({ ...BUILDING_ROW, site: { project: { orgId: OTHER_ORG_ID } } });
    await expect(
      makeCaller(p).requestUpload({
        orgId: ORG_ID,
        buildingId: BUILDING_ID,
        contentType: 'image/png',
        sizeBytes: 1_000_000,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('confirmUpload rejects wrong object key prefix → BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).confirmUpload({
        orgId: ORG_ID,
        buildingId: BUILDING_ID,
        objectKey: 'uploads/staging/orgs/OTHER/buildings/OTHER/uuid.png',
        imageWidth: 800,
        imageHeight: 600,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('confirmUpload with correct prefix updates building image fields', async () => {
    const { headObject } = await import('../../lib/storage/s3');
    const p = makePrisma();
    p.building.update.mockResolvedValue({
      ...BUILDING_ROW,
      imageUrl: 'https://cdn.example.com/uploads/staging/orgs/cmorg000000000000000000001/buildings/cmbuilding000000000000001/uuid.png',
      imageWidth: 800,
      imageHeight: 600,
    });
    const result = await makeCaller(p).confirmUpload({
      orgId: ORG_ID,
      buildingId: BUILDING_ID,
      objectKey: `uploads/staging/orgs/${ORG_ID}/buildings/${BUILDING_ID}/uuid.png`,
      imageWidth: 800,
      imageHeight: 600,
    });
    expect(result).toMatchObject({ imageWidth: 800, imageHeight: 600 });
  });

  it('replaceImage rejects mismatched prefix → BAD_REQUEST', async () => {
    const p = makePrisma();
    await expect(
      makeCaller(p).replaceImage({
        orgId: ORG_ID,
        buildingId: BUILDING_ID,
        objectKey: 'uploads/staging/orgs/WRONG/buildings/WRONG/uuid.png',
        imageWidth: 800,
        imageHeight: 600,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
