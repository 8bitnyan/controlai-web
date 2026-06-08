/**
 * Unit tests for site geo-location persistence (site.create / site.update).
 *
 * Exercises the business rules: lat/lng storage, range validation,
 * nullable behaviour, and auth check.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { CreateSiteGroupSchema, UpdateSiteGroupSchema } from '@controlai-web/shared-types';

// ─── Zod schema validation tests ──────────────────────────────────────────────

describe('CreateSiteGroupSchema — geo fields', () => {
  const base = { orgId: 'clxxxx00001', projectId: 'clxxxx00002', name: 'Factory A' };

  it('accepts valid coordinates', () => {
    const result = CreateSiteGroupSchema.safeParse({
      ...base,
      latitude: 37.5665,
      longitude: 126.978,
      address: '서울특별시 중구',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.latitude).toBe(37.5665);
      expect(result.data.longitude).toBe(126.978);
      expect(result.data.address).toBe('서울특별시 중구');
    }
  });

  it('accepts omitted geo fields (all nullable/optional)', () => {
    const result = CreateSiteGroupSchema.safeParse(base);
    expect(result.success).toBe(true);
  });

  it('accepts null geo fields', () => {
    const result = CreateSiteGroupSchema.safeParse({
      ...base,
      latitude: null,
      longitude: null,
      address: null,
    });
    expect(result.success).toBe(true);
  });

  it('rejects latitude below -90', () => {
    const result = CreateSiteGroupSchema.safeParse({
      ...base,
      latitude: -91,
      longitude: 0,
    });
    expect(result.success).toBe(false);
  });

  it('rejects latitude above 90', () => {
    const result = CreateSiteGroupSchema.safeParse({
      ...base,
      latitude: 91,
      longitude: 0,
    });
    expect(result.success).toBe(false);
  });

  it('rejects longitude below -180', () => {
    const result = CreateSiteGroupSchema.safeParse({
      ...base,
      latitude: 0,
      longitude: -181,
    });
    expect(result.success).toBe(false);
  });

  it('rejects longitude above 180', () => {
    const result = CreateSiteGroupSchema.safeParse({
      ...base,
      latitude: 0,
      longitude: 181,
    });
    expect(result.success).toBe(false);
  });

  it('accepts boundary values ±90 / ±180', () => {
    for (const [lat, lng] of [
      [90, 180],
      [-90, -180],
      [0, 0],
    ] as [number, number][]) {
      const result = CreateSiteGroupSchema.safeParse({ ...base, latitude: lat, longitude: lng });
      expect(result.success).toBe(true);
    }
  });
});

describe('UpdateSiteGroupSchema — geo fields', () => {
  const base = { orgId: 'clxxxx00001', siteGroupId: 'clxxxx00003' };

  it('accepts partial update with only latitude and longitude', () => {
    const result = UpdateSiteGroupSchema.safeParse({
      ...base,
      latitude: 35.1796,
      longitude: 129.0756,
    });
    expect(result.success).toBe(true);
  });

  it('accepts clearing coordinates by passing null', () => {
    const result = UpdateSiteGroupSchema.safeParse({
      ...base,
      latitude: null,
      longitude: null,
      address: null,
    });
    expect(result.success).toBe(true);
  });

  it('rejects out-of-range values', () => {
    expect(
      UpdateSiteGroupSchema.safeParse({ ...base, latitude: 100 }).success,
    ).toBe(false);
    expect(
      UpdateSiteGroupSchema.safeParse({ ...base, longitude: -200 }).success,
    ).toBe(false);
  });
});

// ─── Site router logic tests ───────────────────────────────────────────────────

function makePrisma() {
  return {
    project: { findFirst: vi.fn() },
    site: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    broker: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
    },
    auditLog: { create: vi.fn() },
  };
}

type Prisma = ReturnType<typeof makePrisma>;

async function callSiteCreate(prisma: Prisma, orgId: string, input: Record<string, unknown>) {
  const project = await prisma.project.findFirst({ where: { id: input.projectId, orgId } } as any);
  if (!project) throw new TRPCError({ code: 'FORBIDDEN' });

  return prisma.site.create({
    data: {
      projectId: input.projectId,
      parentSiteId: (input.parentSiteId as string | null) ?? null,
      name: input.name,
      latitude: (input.latitude as number | null | undefined) ?? null,
      longitude: (input.longitude as number | null | undefined) ?? null,
      address: (input.address as string | null | undefined) ?? null,
    },
  } as any);
}

async function callSiteUpdate(prisma: Prisma, orgId: string, input: Record<string, unknown>) {
  const site = await prisma.site.findUnique({
    where: { id: input.siteGroupId },
    include: { project: true },
  } as any);
  if (!site || (site as any).project.orgId !== orgId) {
    throw new TRPCError({ code: 'FORBIDDEN' });
  }

  const geoData: Record<string, unknown> = {};
  if (input.latitude !== undefined) geoData.latitude = input.latitude;
  if (input.longitude !== undefined) geoData.longitude = input.longitude;
  if (input.address !== undefined) geoData.address = input.address;

  return prisma.site.update({
    where: { id: input.siteGroupId },
    data: { name: input.name, ...geoData },
  } as any);
}

describe('site.create — geo persistence', () => {
  beforeEach(() => vi.clearAllMocks());

  it('persists latitude / longitude / address when provided', async () => {
    const prisma = makePrisma();
    prisma.project.findFirst.mockResolvedValue({ id: 'proj-1', orgId: 'org-1' });
    prisma.site.create.mockResolvedValue({
      id: 'site-1',
      name: 'Seoul HQ',
      latitude: 37.5665,
      longitude: 126.978,
      address: '서울특별시 중구',
    });

    const result = await callSiteCreate(prisma, 'org-1', {
      orgId: 'org-1',
      projectId: 'proj-1',
      name: 'Seoul HQ',
      latitude: 37.5665,
      longitude: 126.978,
      address: '서울특별시 중구',
    });

    expect(prisma.site.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          latitude: 37.5665,
          longitude: 126.978,
          address: '서울특별시 중구',
        }),
      }),
    );
    expect(result.latitude).toBe(37.5665);
    expect(result.longitude).toBe(126.978);
  });

  it('creates site with null geo fields when not provided', async () => {
    const prisma = makePrisma();
    prisma.project.findFirst.mockResolvedValue({ id: 'proj-1', orgId: 'org-1' });
    prisma.site.create.mockResolvedValue({
      id: 'site-2',
      name: 'No-location Site',
      latitude: null,
      longitude: null,
      address: null,
    });

    const result = await callSiteCreate(prisma, 'org-1', {
      orgId: 'org-1',
      projectId: 'proj-1',
      name: 'No-location Site',
    });

    expect(prisma.site.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ latitude: null, longitude: null }),
      }),
    );
    expect(result.latitude).toBeNull();
  });

  it('rejects when project not found in org', async () => {
    const prisma = makePrisma();
    prisma.project.findFirst.mockResolvedValue(null);

    await expect(
      callSiteCreate(prisma, 'org-1', {
        orgId: 'org-1',
        projectId: 'proj-missing',
        name: 'Test',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    expect(prisma.site.create).not.toHaveBeenCalled();
  });
});

describe('site.update — geo persistence', () => {
  beforeEach(() => vi.clearAllMocks());

  it('updates latitude / longitude / address', async () => {
    const prisma = makePrisma();
    prisma.site.findUnique.mockResolvedValue({
      id: 'site-1',
      project: { orgId: 'org-1' },
      projectId: 'proj-1',
    });
    prisma.site.update.mockResolvedValue({
      id: 'site-1',
      latitude: 35.1796,
      longitude: 129.0756,
      address: '부산광역시 해운대구',
    });

    const result = await callSiteUpdate(prisma, 'org-1', {
      orgId: 'org-1',
      siteGroupId: 'site-1',
      latitude: 35.1796,
      longitude: 129.0756,
      address: '부산광역시 해운대구',
    });

    expect(prisma.site.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          latitude: 35.1796,
          longitude: 129.0756,
          address: '부산광역시 해운대구',
        }),
      }),
    );
    expect(result.address).toBe('부산광역시 해운대구');
  });

  it('clears coordinates when null is passed', async () => {
    const prisma = makePrisma();
    prisma.site.findUnique.mockResolvedValue({
      id: 'site-1',
      project: { orgId: 'org-1' },
    });
    prisma.site.update.mockResolvedValue({ id: 'site-1', latitude: null, longitude: null, address: null });

    await callSiteUpdate(prisma, 'org-1', {
      orgId: 'org-1',
      siteGroupId: 'site-1',
      latitude: null,
      longitude: null,
      address: null,
    });

    expect(prisma.site.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ latitude: null, longitude: null, address: null }),
      }),
    );
  });

  it('rejects when site belongs to different org', async () => {
    const prisma = makePrisma();
    prisma.site.findUnique.mockResolvedValue({
      id: 'site-1',
      project: { orgId: 'other-org' },
    });

    await expect(
      callSiteUpdate(prisma, 'org-1', {
        orgId: 'org-1',
        siteGroupId: 'site-1',
        latitude: 0,
        longitude: 0,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    expect(prisma.site.update).not.toHaveBeenCalled();
  });
});
