import type { PrismaClient } from '@controlai-web/db';
import { DeviceTypeCategory } from '@controlai-web/db';
import { listDeviceTypesFromCode, hydrateRegistryFromDb } from '@controlai-web/shared-types';

function toPrismaCategory(c: string): DeviceTypeCategory {
  return c.toUpperCase() as DeviceTypeCategory;
}

export async function seedDeviceTypesFromCode(prisma: PrismaClient): Promise<void> {
  const manifests = listDeviceTypesFromCode();
  for (const manifest of manifests) {
    const existing = await prisma.deviceType.findUnique({ where: { id: manifest.id } });
    if (existing && existing.source !== 'BUILTIN') continue;
    const category = toPrismaCategory(manifest.category);
    await prisma.deviceType.upsert({
      where: { id: manifest.id },
      update: { category, displayName: manifest.displayName, manufacturer: manifest.manufacturer, model: manifest.model, currentVersion: '1.0', source: 'BUILTIN' },
      create: { id: manifest.id, category, displayName: manifest.displayName, manufacturer: manifest.manufacturer, model: manifest.model, currentVersion: '1.0', source: 'BUILTIN', tags: [] },
    });
    await prisma.deviceTypeVersion.upsert({
      where: { deviceTypeId_version: { deviceTypeId: manifest.id, version: '1.0' } },
      update: {},
      create: { deviceTypeId: manifest.id, version: '1.0', manifest: manifest as unknown as object, isBreaking: false },
    });
  }
}

export { hydrateRegistryFromDb };
