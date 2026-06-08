import { describe, expect, it, vi } from 'vitest';
import { listDeviceTypesFromCode } from '@controlai-web/shared-types';
import { seedDeviceTypesFromCode } from '../seed-device-types';

const totalManifestCount = listDeviceTypesFromCode().length;

describe('seedDeviceTypesFromCode', () => {
  it('empty DB seeds all builtin manifests including gateway and sensor', async () => {
    const prisma: any = { deviceType: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn() }, deviceTypeVersion: { upsert: vi.fn() } };
    await seedDeviceTypesFromCode(prisma);
    expect(prisma.deviceType.upsert).toHaveBeenCalledTimes(totalManifestCount);
  });

  it('seeds gateway and sensor categories as part of the curated catalog', async () => {
    const prisma: any = { deviceType: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn() }, deviceTypeVersion: { upsert: vi.fn() } };
    await seedDeviceTypesFromCode(prisma);
    const seededCategories = prisma.deviceType.upsert.mock.calls.map((c: any[]) => c[0].create.category);
    expect(seededCategories).toContain('GATEWAY');
    expect(seededCategories).toContain('SENSOR');
  });

  it('preserves ADMIN_EDITED/CUSTOM rows and only seeds new builtin ids', async () => {
    const prisma: any = {
      deviceType: {
        findUnique: vi.fn(async ({ where: { id } }: any) => (id === 'core-generic-tsdb' ? { id, source: 'ADMIN_EDITED' } : id === 'core-generic-broker' ? { id, source: 'CUSTOM' } : null)),
        upsert: vi.fn(),
      },
      deviceTypeVersion: { upsert: vi.fn() },
    };
    await seedDeviceTypesFromCode(prisma);
    const seededIds = prisma.deviceType.upsert.mock.calls.map((c: any[]) => c[0].where.id);
    expect(seededIds).not.toContain('core-generic-tsdb');
    expect(seededIds).not.toContain('core-generic-broker');
  });
});
