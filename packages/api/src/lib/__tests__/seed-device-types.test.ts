import { describe, expect, it, vi } from 'vitest';
import { listDeviceTypesFromCode } from '@controlai-web/shared-types';
import { seedDeviceTypesFromCode } from '../seed-device-types';

describe('seedDeviceTypesFromCode', () => {
  it('empty DB seeds all builtin manifests', async () => {
    const prisma: any = { deviceType: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn() }, deviceTypeVersion: { upsert: vi.fn() } };
    await seedDeviceTypesFromCode(prisma);
    expect(listDeviceTypesFromCode()).toHaveLength(15);
    expect(prisma.deviceType.upsert).toHaveBeenCalledTimes(15);
  });

  it('preserves ADMIN_EDITED/CUSTOM rows and only seeds new builtin ids', async () => {
    const prisma: any = {
      deviceType: {
        findUnique: vi.fn(async ({ where: { id } }: any) => (id === 'core-generic-sensor' ? { id, source: 'ADMIN_EDITED' } : id === 'core-generic-gateway' ? { id, source: 'CUSTOM' } : null)),
        upsert: vi.fn(),
      },
      deviceTypeVersion: { upsert: vi.fn() },
    };
    await seedDeviceTypesFromCode(prisma);
    const seededIds = prisma.deviceType.upsert.mock.calls.map((c: any[]) => c[0].where.id);
    expect(seededIds).not.toContain('core-generic-sensor');
    expect(seededIds).not.toContain('core-generic-gateway');
  });
});
