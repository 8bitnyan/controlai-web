import { describe, it, expect } from 'vitest';
import { __resetRegistryForTests, registerDeviceType, validateConnection } from '@controlai-web/shared-types';

describe('validateConnection', () => {
  it('allows broker -> ingest via implicit ports', () => {
    __resetRegistryForTests();
    registerDeviceType({ id: 'broker', displayName: 'b', manufacturer: 'm', model: 'x', category: 'broker', firmwareTypeIds: [], ports: [{ id: 'out', direction: 'out', portType: 'mqtt-topic', maxCount: 1, provides: ['mqtt-stream'], accepts: [] }], visual: { iconRef: 'radio-tower', accentColor: '#111111' }, datasheet: { certifications: [] }, registrationHints: { expectedChildTypeIds: [] }, constraints: { minIntervalMs: 100 } });
    registerDeviceType({ id: 'ingest', displayName: 'i', manufacturer: 'm', model: 'x', category: 'ingest', firmwareTypeIds: [], ports: [], visual: { iconRef: 'database-zap', accentColor: '#111111' }, datasheet: { certifications: [] }, registrationHints: { expectedChildTypeIds: [] }, constraints: { minIntervalMs: 100 } });
    expect(validateConnection({ sourceId: 'broker', sourcePortId: 'out', sourceCurrentChildren: 0, targetId: 'ingest', targetPortId: '_mqtt_in', targetCurrentParents: 0 }).ok).toBe(true);
  });
  it('allows sensor->gateway with non-matching port tags (tag gate intentionally removed)', () => {
    // The category-adjacency model does NOT enforce provides/accepts tag matching.
    // Signal format is uniform across the pipeline; direction + capacity are the only per-port gates.
    __resetRegistryForTests();
    registerDeviceType({ id: 'src', displayName: 's', manufacturer: 'm', model: 'x', category: 'sensor', firmwareTypeIds: [], ports: [{ id: 'out', direction: 'out', portType: 'mqtt-topic', maxCount: 1, provides: ['a'], accepts: [] }], defaultSignal: { rateMs: 1000, format: 'json', units: 'u', range: { min: 0, max: 1 } }, visual: { iconRef: 'gauge', accentColor: '#111111' }, datasheet: { certifications: [] }, registrationHints: { expectedChildTypeIds: [] }, constraints: { minIntervalMs: 100 } });
    registerDeviceType({ id: 'dst', displayName: 'd', manufacturer: 'm', model: 'x', category: 'gateway', firmwareTypeIds: [], ports: [{ id: 'in', direction: 'in', portType: 'mqtt-topic', maxCount: 1, provides: [], accepts: ['b'] }], visual: { iconRef: 'router', accentColor: '#111111' }, datasheet: { certifications: [] }, registrationHints: { expectedChildTypeIds: [] }, constraints: { minIntervalMs: 100 } });
    expect(validateConnection({ sourceId: 'src', sourcePortId: 'out', sourceCurrentChildren: 0, targetId: 'dst', targetPortId: 'in', targetCurrentParents: 0 }).ok).toBe(true);
  });
});
