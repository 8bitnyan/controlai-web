import { beforeEach, describe, expect, it, vi } from 'vitest';

const cases = [
  { id: 'modules-main', category: 'gateway', firmwareTypeIds: ['MODULES_MAIN', 'DAEJAK_MAIN', 'DAEJAK_MAIN_V1'], modulePath: '../../manifests/modules/modules-main' },
  { id: 'modules-vm', category: 'sensor', firmwareTypeIds: ['MODULES_VM', 'DAEJAK_VM'], modulePath: '../../manifests/modules/modules-vm' },
  { id: 'modules-sensor', category: 'sensor', firmwareTypeIds: ['MODULES_SENSOR', 'DAEJAK_SENSOR'], modulePath: '../../manifests/modules/modules-sensor' },
  { id: 'modules-inclino', category: 'sensor', firmwareTypeIds: ['MODULES_INCLINO', 'DAEJAK_INCLINO'], modulePath: '../../manifests/modules/modules-inclino' },
  { id: 'modules-motor', category: 'sensor', firmwareTypeIds: ['MODULES_MOTOR', 'DAEJAK_MOTOR'], modulePath: '../../manifests/modules/modules-motor' },
  { id: 'modules-control', category: 'sensor', firmwareTypeIds: ['MODULES_CONTROL', 'DAEJAK_CONTROL'], modulePath: '../../manifests/modules/modules-control' },
  { id: 'modules-mux', category: 'sensor', firmwareTypeIds: ['MODULES_MUX', 'DAEJAK_MUX'], modulePath: '../../manifests/modules/modules-mux' },
] as const;

describe('modules manifests', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it.each(cases)('registers $id', async ({ id, category, firmwareTypeIds, modulePath }) => {
    const registry = await import('../../registry');
    registry.__resetRegistryForTests();
    await import(modulePath);
    const manifest = registry.getDeviceType(id);
    expect(manifest).toBeDefined();
    expect(manifest?.category).toBe(category);
    expect(manifest?.firmwareTypeIds).toEqual(firmwareTypeIds);
    expect(manifest).toMatchSnapshot();
  });
});
