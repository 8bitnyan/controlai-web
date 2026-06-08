import { beforeEach, describe, expect, it } from 'vitest';
import { DeviceType } from '../schema';
import { __resetRegistryForTests, registerDeviceType, validateConnection } from '../registry';

const sensorJson: DeviceType = {
  id: 'core-generic-sensor', displayName: 'Sensor', manufacturer: 'Core', model: 'S1', category: 'sensor',
  firmwareTypeIds: [], ports: [{ id: 'out-1', direction: 'out', portType: 'rs485-bus', maxCount: 2, provides: ['rs485-uplink'], accepts: [] }], defaultSignal: { rateMs: 1000, format: 'json', units: 'C', range: { min: 0, max: 100 } },
  visual: { iconRef: 'gauge', accentColor: '#10b981' }, datasheet: { certifications: [] }, registrationHints: { expectedChildTypeIds: [] }, constraints: { minIntervalMs: 100 },
};
const sensorAnalog: DeviceType = {
  ...sensorJson,
  id: 'analog-sensor',
  model: 'S2',
  ports: [{ id: 'out-1', direction: 'out', portType: 'analog-input', maxCount: 2, provides: ['analog-uplink'], accepts: [] }],
  defaultSignal: { rateMs: 1000, format: 'binary', units: 'C', range: { min: 0, max: 100 } },
};
const gateway: DeviceType = {
  id: 'core-generic-gateway', displayName: 'Gateway', manufacturer: 'Core', model: 'G1', category: 'gateway', firmwareTypeIds: [],
  ports: [
    { id: 'rs485-1', direction: 'in', portType: 'rs485-bus', maxCount: 2, provides: [], accepts: ['rs485-uplink'] },
    { id: 'analog-1', direction: 'in', portType: 'analog-input', maxCount: 2, provides: [], accepts: ['analog-uplink'] },
  ],
  visual: { iconRef: 'router', accentColor: '#3b82f6' }, datasheet: { certifications: [] }, registrationHints: { expectedChildTypeIds: [] }, constraints: { minIntervalMs: 100 },
};
const broker: DeviceType = {
  id: 'core-generic-broker', displayName: 'Broker', manufacturer: 'Core', model: 'B1', category: 'broker', firmwareTypeIds: [],
  ports: [{ id: 'mqtt-1', direction: 'bidir', portType: 'mqtt-topic', maxCount: 10, provides: ['mqtt-stream'], accepts: ['mqtt-stream'] }],
  visual: { iconRef: 'radio-tower', accentColor: '#f59e0b' }, datasheet: { certifications: [] }, registrationHints: { expectedChildTypeIds: [] }, constraints: { minIntervalMs: 100 },
};
const gatewayWithMqttPub: DeviceType = {
  ...gateway,
  id: 'gateway-with-mqtt-pub',
  ports: [
    { id: 'rs485-1', direction: 'in', portType: 'rs485-bus', maxCount: 2, provides: [], accepts: ['rs485-uplink'] },
    { id: 'mqtt-pub', direction: 'out', portType: 'mqtt-topic', maxCount: 1, provides: ['mqtt-stream'], accepts: [] },
  ],
};
const modulesMain: DeviceType = {
  ...gateway,
  id: 'modules-main',
  ports: [
    { id: 'rs485-1', direction: 'in', portType: 'rs485-bus', maxCount: 16, provides: [], accepts: ['rs485-uplink'] },
    { id: 'mqtt-out', direction: 'out', portType: 'mqtt-topic', maxCount: 1, provides: ['mqtt-stream'], accepts: [] },
  ],
};
const genericMainGateway: DeviceType = {
  ...gateway,
  id: 'core-generic-main-gateway',
  ports: [
    { id: 'rs485-1', direction: 'in', portType: 'rs485-bus', maxCount: 16, provides: [], accepts: ['rs485-uplink'] },
    { id: 'rs485-2', direction: 'in', portType: 'rs485-bus', maxCount: 16, provides: [], accepts: ['rs485-uplink'] },
    { id: 'mqtt-listen', direction: 'in', portType: 'mqtt-topic', maxCount: 1, provides: [], accepts: ['mqtt-stream'] },
    { id: 'mqtt-out', direction: 'out', portType: 'mqtt-topic', maxCount: 1, provides: ['mqtt-stream'], accepts: [] },
  ],
};

describe('validateConnection', () => {
  beforeEach(() => {
    __resetRegistryForTests();
    registerDeviceType(sensorJson);
    registerDeviceType(sensorAnalog);
    registerDeviceType(gateway);
    registerDeviceType(gatewayWithMqttPub);
    registerDeviceType(modulesMain);
    registerDeviceType(genericMainGateway);
    registerDeviceType(broker);
  });

  it('returns ok for sensor->gateway via rs485 bus', () => {
    expect(validateConnection({ sourceId: sensorJson.id, sourceCurrentChildren: 0, targetId: gateway.id, targetPortId: 'rs485-1', targetCurrentParents: 0 })).toEqual({ ok: true });
  });
  it('unknown source id', () => {
    const result = validateConnection({ sourceId: 'missing', sourceCurrentChildren: 0, targetId: gateway.id, targetCurrentParents: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('UNKNOWN_DEVICE_TYPE');
  });
  it('unknown target id', () => {
    const result = validateConnection({ sourceId: sensorJson.id, sourceCurrentChildren: 0, targetId: 'missing', targetCurrentParents: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('UNKNOWN_DEVICE_TYPE');
  });
  it('invalid category pair broker->sensor', () => {
    const result = validateConnection({ sourceId: broker.id, sourceCurrentChildren: 0, targetId: sensorJson.id, targetCurrentParents: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INVALID_CATEGORY_PAIR');
  });
  it('uniform signal format: analog sensor->gateway is allowed (no tag/protocol gate)', () => {
    const result = validateConnection({ sourceId: sensorAnalog.id, sourceCurrentChildren: 0, targetId: gateway.id, targetPortId: 'rs485-1', targetCurrentParents: 0 });
    expect(result.ok).toBe(true);
  });
  it('capacity exceeded source side', () => {
    const sourceWithOut = { ...sensorJson, id: 'sensor-with-port', ports: [{ id: 'out-1', direction: 'out', portType: 'rs485-bus', maxCount: 1, provides: ['rs485-uplink'], accepts: [] }] };
    registerDeviceType(sourceWithOut);
    const result = validateConnection({ sourceId: sourceWithOut.id, sourcePortId: 'out-1', sourceCurrentChildren: 1, targetId: gateway.id, targetPortId: 'rs485-1', targetCurrentParents: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('CAPACITY_EXCEEDED');
  });
  it('capacity exceeded target side', () => {
    const result = validateConnection({ sourceId: sensorJson.id, sourceCurrentChildren: 0, targetId: gateway.id, targetPortId: 'rs485-1', targetCurrentParents: 2 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('CAPACITY_EXCEEDED');
  });
  it('ordered check keeps unknown before other errors', () => {
    const result = validateConnection({ sourceId: 'missing', sourceCurrentChildren: 99, targetId: 'missing-target', targetPortId: 'nope', targetCurrentParents: 99 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('UNKNOWN_DEVICE_TYPE');
  });
  it('category gate rejects broker->gateway (reverse pipeline)', () => {
    const result = validateConnection({ sourceId: broker.id, sourceCurrentChildren: 0, targetId: gateway.id, targetPortId: 'rs485-1', targetCurrentParents: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INVALID_CATEGORY_PAIR');
  });
  it('sensor json matches rs485-uplink tag', () => expect(validateConnection({ sourceId: sensorJson.id, sourceCurrentChildren: 0, targetId: gateway.id, targetPortId: 'rs485-1', targetCurrentParents: 0 }).ok).toBe(true));
  it('target port missing by id yields protocol mismatch when explicit', () => {
    const result = validateConnection({ sourceId: sensorJson.id, sourceCurrentChildren: 0, targetId: gateway.id, targetPortId: 'missing-port', targetCurrentParents: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('PROTOCOL_MISMATCH');
  });
  it('without targetPortId can still validate by category pair', () => expect(validateConnection({ sourceId: sensorJson.id, sourceCurrentChildren: 0, targetId: gateway.id, targetCurrentParents: 0 }).ok).toBe(true));
  it('success when source and target within capacity', () => expect(validateConnection({ sourceId: sensorJson.id, sourceCurrentChildren: 0, targetId: gateway.id, targetPortId: 'rs485-1', targetCurrentParents: 1 }).ok).toBe(true));
  it('result shape includes reason when not ok', () => {
    const result = validateConnection({ sourceId: broker.id, sourceCurrentChildren: 0, targetId: sensorJson.id, targetCurrentParents: 0 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.length).toBeGreaterThan(0);
  });
  it('sourcePortId missing does not block if category/protocol passes', () => expect(validateConnection({ sourceId: sensorJson.id, sourceCurrentChildren: 0, targetId: gateway.id, targetPortId: 'rs485-1', targetCurrentParents: 0 }).ok).toBe(true));

  describe('gateway with mqtt-pub port', () => {
    it('gateway→broker succeeds via mqtt-pub provides mqtt-stream', () => {
      expect(validateConnection({ sourceId: gatewayWithMqttPub.id, sourcePortId: 'mqtt-pub', sourceCurrentChildren: 0, targetId: broker.id, targetPortId: 'mqtt-1', targetCurrentParents: 0 })).toEqual({ ok: true });
    });
    it('gateway→broker succeeds without explicit port ids (auto-resolve)', () => {
      expect(validateConnection({ sourceId: gatewayWithMqttPub.id, sourceCurrentChildren: 0, targetId: broker.id, targetCurrentParents: 0 }).ok).toBe(true);
    });
    it('gateway→broker fails when mqtt-pub capacity exceeded (maxCount:1)', () => {
      const result = validateConnection({ sourceId: gatewayWithMqttPub.id, sourcePortId: 'mqtt-pub', sourceCurrentChildren: 1, targetId: broker.id, targetPortId: 'mqtt-1', targetCurrentParents: 0 });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe('CAPACITY_EXCEEDED');
    });
    it('sensor→gateway still ok (regression)', () => {
      expect(validateConnection({ sourceId: sensorJson.id, sourceCurrentChildren: 0, targetId: gatewayWithMqttPub.id, targetPortId: 'rs485-1', targetCurrentParents: 0 }).ok).toBe(true);
    });
  });

  describe('modules-main mqtt-out port (DB-aligned)', () => {
    it('modules-main → broker succeeds via mqtt-out provides mqtt-stream', () => {
      expect(validateConnection({ sourceId: 'modules-main', sourcePortId: 'mqtt-out', sourceCurrentChildren: 0, targetId: broker.id, targetPortId: 'mqtt-1', targetCurrentParents: 0 })).toEqual({ ok: true });
    });
    it('modules-main → broker succeeds without explicit port ids (auto-resolve)', () => {
      expect(validateConnection({ sourceId: 'modules-main', sourceCurrentChildren: 0, targetId: broker.id, targetCurrentParents: 0 }).ok).toBe(true);
    });
    it('modules-main → broker fails when mqtt-out capacity exceeded', () => {
      const result = validateConnection({ sourceId: 'modules-main', sourcePortId: 'mqtt-out', sourceCurrentChildren: 1, targetId: broker.id, targetPortId: 'mqtt-1', targetCurrentParents: 0 });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe('CAPACITY_EXCEEDED');
    });
    it('sensor → modules-main rs485-1 still ok (regression)', () => {
      expect(validateConnection({ sourceId: sensorJson.id, sourceCurrentChildren: 0, targetId: 'modules-main', targetPortId: 'rs485-1', targetCurrentParents: 0 }).ok).toBe(true);
    });
    it('zero-port sensor gets implicit _sensor_out and connects to modules-main rs485-1', () => {
      const zeroPortSensor: DeviceType = {
        id: 'zero-port-sensor', displayName: 'Zero Port Sensor', manufacturer: 'Test', model: 'Z1', category: 'sensor',
        firmwareTypeIds: [], ports: [], defaultSignal: { rateMs: 1000, format: 'json', units: 'V', range: { min: 0, max: 24 } },
        visual: { iconRef: 'gauge', accentColor: '#10b981' }, datasheet: { certifications: [] }, registrationHints: { expectedChildTypeIds: [] }, constraints: { minIntervalMs: 100 },
      };
      registerDeviceType(zeroPortSensor);
      expect(validateConnection({ sourceId: 'zero-port-sensor', sourceCurrentChildren: 0, targetId: 'modules-main', targetPortId: 'rs485-1', targetCurrentParents: 0 }).ok).toBe(true);
    });
  });

  describe('core-generic-main-gateway mqtt-out port', () => {
    it('generic-main-gateway → broker succeeds via mqtt-out provides mqtt-stream', () => {
      expect(validateConnection({ sourceId: 'core-generic-main-gateway', sourcePortId: 'mqtt-out', sourceCurrentChildren: 0, targetId: broker.id, targetPortId: 'mqtt-1', targetCurrentParents: 0 })).toEqual({ ok: true });
    });
    it('generic-main-gateway → broker succeeds without explicit port ids (auto-resolve)', () => {
      expect(validateConnection({ sourceId: 'core-generic-main-gateway', sourceCurrentChildren: 0, targetId: broker.id, targetCurrentParents: 0 }).ok).toBe(true);
    });
    it('sensor → generic-main-gateway rs485-1 still ok (regression)', () => {
      expect(validateConnection({ sourceId: sensorJson.id, sourceCurrentChildren: 0, targetId: 'core-generic-main-gateway', targetPortId: 'rs485-1', targetCurrentParents: 0 }).ok).toBe(true);
    });
  });
});
