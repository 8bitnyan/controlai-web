import { describe, expect, it } from 'vitest';
import { assertKnownDeviceType, listDeviceTypes, validateConnection } from '../device-types';
import '../device-types';

const NEW_IDS = [
  'core-generic-main-gateway',
  'core-generic-sensor-input',
  'core-generic-tilt-linear',
  'core-generic-vibration-tilt-standalone',
  'core-generic-control-485x2',
  'core-generic-vibrating-wire-sensor',
  'core-generic-noise-meter',
] as const;

describe('device type new manifests', () => {
  it('loads all seven manifests and resolves known ids', () => {
    const ids = new Set(listDeviceTypes().map((item) => item.id));
    for (const id of NEW_IDS) {
      expect(ids.has(id)).toBe(true);
      expect(() => assertKnownDeviceType(id)).not.toThrow();
    }
  });

  it('rejects sensor→sensor wiring but allows sensor→gateway under the uniform RS485 model', () => {
    // sensor → sensor is not a valid pipeline hop (category adjacency).
    const sensorToSensor = validateConnection({
      sourceId: 'core-generic-noise-meter',
      sourceCurrentChildren: 0,
      targetId: 'core-generic-sensor-input',
      targetPortId: 'noise-input',
      targetCurrentParents: 0,
    });
    expect(sensorToSensor.ok).toBe(false);

    // sensor → gateway is always valid now (all sensor↔gateway links are RS485);
    // no per-port protocol/tag gate.
    const sensorToGateway = validateConnection({
      sourceId: 'core-generic-noise-meter',
      sourceCurrentChildren: 0,
      targetId: 'core-generic-main-gateway',
      targetPortId: 'rs485-1',
      targetCurrentParents: 0,
    });
    expect(sensorToGateway.ok).toBe(true);
  });

  it('allows gateway parenting and rejects out-to-out self-targeting', () => {
    expect(
      validateConnection({
        sourceId: 'core-generic-tilt-linear',
        sourceCurrentChildren: 0,
        targetId: 'core-generic-main-gateway',
        targetPortId: 'rs485-1',
        targetCurrentParents: 0,
      }).ok,
    ).toBe(true);

    const selfTarget = validateConnection({
      sourceId: 'core-generic-tilt-linear',
      sourceCurrentChildren: 0,
      targetId: 'core-generic-tilt-linear',
      targetPortId: 'upstream',
      targetCurrentParents: 0,
    });
    expect(selfTarget.ok).toBe(false);
  });
});
