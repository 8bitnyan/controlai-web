import { describe, expect, it, beforeEach } from 'vitest';
import { registerDeviceType, __resetRegistryForTests } from '@controlai-web/shared-types';
import { parsePayloadTopology } from '../payload-topology';

/** Register minimal test manifests covering both sensor and gateway codes. */
function setupRegistry(): void {
  __resetRegistryForTests();
  registerDeviceType({
    id: 'modules-vm',
    displayName: 'MODULES VM',
    manufacturer: 'MODULES',
    model: 'VM',
    category: 'sensor',
    visual: { iconRef: 'box', accentColor: '#888888' },
    ports: [],
    constraints: { minIntervalMs: 100 },
    defaultSignal: { rateMs: 1000, format: 'json', units: 'value', range: { min: 0, max: 100 } },
    datasheet: { certifications: [] },
    registrationHints: { expectedChildTypeIds: [] },
    firmwareTypeIds: ['DAEJAK_VM', 'MODULES_VM'],
  } as Parameters<typeof registerDeviceType>[0]);
  registerDeviceType({
    id: 'modules-main',
    displayName: 'MODULES MAIN',
    manufacturer: 'MODULES',
    model: 'MAIN',
    category: 'gateway',
    visual: { iconRef: 'router', accentColor: '#2563eb' },
    ports: [
      { id: 'rs485-1', direction: 'in', portType: 'rs485-bus', maxCount: 16, provides: [], accepts: ['rs485-uplink'] },
      { id: 'mqtt-out', direction: 'out', portType: 'mqtt-topic', maxCount: 1, provides: ['mqtt-stream'], accepts: [] },
    ],
    constraints: { minIntervalMs: 100 },
    datasheet: { certifications: [] },
    registrationHints: { expectedChildTypeIds: [] },
    firmwareTypeIds: ['MODULES_MAIN', 'DAEJAK_MAIN', 'DAEJAK_MAIN_V1'],
  } as Parameters<typeof registerDeviceType>[0]);
}

/** Build a 12-byte id as Uint8Array. */
function makeId(fill: number): Uint8Array {
  return new Uint8Array(12).fill(fill);
}

/** Expected 24-char uppercase hex for a 12-byte uniform fill. */
function expectedHex(fill: number): string {
  return fill.toString(16).padStart(2, '0').repeat(12).toUpperCase();
}

describe('parsePayloadTopology', () => {
  beforeEach(setupRegistry);

  it('returns empty children array when info.devices is absent', () => {
    const payload = { id: makeId(0xaa), type: 'DAEJAK_MAIN' };
    const result = parsePayloadTopology(payload);
    expect(result.children).toEqual([]);
    expect(result.gateway.idHex).toBe(expectedHex(0xaa));
  });

  it('returns empty children when info.devices is an empty array', () => {
    const payload = { id: makeId(0x01), type: 'DAEJAK_MAIN', info: { devices: [] } };
    const result = parsePayloadTopology(payload);
    expect(result.children).toHaveLength(0);
  });

  it('parses N children from info.devices[] with Uint8Array ids', () => {
    const payload = {
      id: makeId(0x11),
      type: 'DAEJAK_MAIN',
      info: {
        devices: [
          { id: makeId(0x22), type: 'DAEJAK_VM' },
          { id: makeId(0x33), type: 'DAEJAK_VM' },
        ],
      },
    };
    const result = parsePayloadTopology(payload);
    expect(result.children).toHaveLength(2);
    expect(result.children[0]!.idHex).toBe(expectedHex(0x22));
    expect(result.children[1]!.idHex).toBe(expectedHex(0x33));
  });

  it('resolves deviceTypeId via firmwareToDeviceTypeId for DAEJAK_VM children', () => {
    const payload = {
      id: makeId(0x10),
      type: 'DAEJAK_MAIN',
      info: {
        devices: [{ id: makeId(0x20), type: 'DAEJAK_VM' }],
      },
    };
    const result = parsePayloadTopology(payload);
    expect(result.children[0]!.deviceTypeId).toBe('modules-vm');
  });

  it('resolves deviceTypeId for MODULES_VM children (modules-vm manifest includes it)', () => {
    const payload = {
      id: makeId(0x10),
      type: 'DAEJAK_MAIN',
      info: {
        devices: [{ id: makeId(0x30), type: 'MODULES_VM' }],
      },
    };
    const result = parsePayloadTopology(payload);
    expect(result.children[0]!.deviceTypeId).toBe('modules-vm');
  });

  it('returns null deviceTypeId for unknown firmware type', () => {
    const payload = {
      id: makeId(0x10),
      type: 'DAEJAK_MAIN',
      info: {
        devices: [{ id: makeId(0x40), type: 'UNKNOWN_TYPE' }],
      },
    };
    const result = parsePayloadTopology(payload);
    expect(result.children[0]!.deviceTypeId).toBeNull();
  });

  it('skips children whose id cannot be converted to hex', () => {
    const payload = {
      id: makeId(0x10),
      type: 'DAEJAK_MAIN',
      info: {
        devices: [
          { id: 'not-a-valid-id', type: 'DAEJAK_VM' },
          { id: makeId(0x55), type: 'DAEJAK_VM' },
        ],
      },
    };
    const result = parsePayloadTopology(payload);
    expect(result.children).toHaveLength(1);
    expect(result.children[0]!.idHex).toBe(expectedHex(0x55));
  });

  it('handles id as number[] array', () => {
    const fill = 0xbc;
    const numberId = Array.from({ length: 12 }, () => fill);
    const payload = {
      id: numberId,
      type: 'DAEJAK_MAIN',
      info: {
        devices: [{ id: numberId, type: 'DAEJAK_VM' }],
      },
    };
    const result = parsePayloadTopology(payload);
    expect(result.gateway.idHex).toBe(expectedHex(fill));
    expect(result.children[0]!.idHex).toBe(expectedHex(fill));
  });

  it('handles id as { type:"Buffer", data:[] } shape', () => {
    const fill = 0x7f;
    const bufferId = { type: 'Buffer' as const, data: Array.from({ length: 12 }, () => fill) };
    const payload = {
      id: bufferId,
      type: 'DAEJAK_MAIN',
      info: {
        devices: [{ id: bufferId, type: 'DAEJAK_VM' }],
      },
    };
    const result = parsePayloadTopology(payload);
    expect(result.gateway.idHex).toBe(expectedHex(fill));
    expect(result.children[0]!.idHex).toBe(expectedHex(fill));
  });

  it('gateway label defaults to firmware type code when present', () => {
    const payload = { id: makeId(0x11), type: 'DAEJAK_MAIN', info: { devices: [] } };
    const result = parsePayloadTopology(payload);
    expect(result.gateway.label).toBe('DAEJAK_MAIN');
  });

  it('gateway label falls back to "Gateway" when type is absent', () => {
    const payload = { id: makeId(0x11) };
    const result = parsePayloadTopology(payload);
    expect(result.gateway.label).toBe('Gateway');
  });

  it('child label uses firmware type code when available, falls back to idHex prefix', () => {
    const payload = {
      id: makeId(0x10),
      type: 'DAEJAK_MAIN',
      info: {
        devices: [
          { id: makeId(0x20), type: 'DAEJAK_VM' },
          { id: makeId(0x30) }, // no type
        ],
      },
    };
    const result = parsePayloadTopology(payload);
    expect(result.children[0]!.label).toBe('DAEJAK_VM');
    // fallback: first 8 chars of idHex
    expect(result.children[1]!.label).toBe(expectedHex(0x30).slice(0, 8));
  });

  // -------------------------------------------------------------------------
  // declaredCategory parsing
  // -------------------------------------------------------------------------

  it('gateway declaredCategory is populated from p.cat when valid', () => {
    const payload = { id: makeId(0xaa), type: 'DAEJAK_MAIN', cat: 'gateway' };
    const result = parsePayloadTopology(payload);
    expect(result.gateway.declaredCategory).toBe('gateway');
  });

  it('gateway declaredCategory is populated from p.category when valid', () => {
    const payload = { id: makeId(0xaa), type: 'DAEJAK_MAIN', category: 'sensor' };
    const result = parsePayloadTopology(payload);
    expect(result.gateway.declaredCategory).toBe('sensor');
  });

  it('gateway declaredCategory is null when field is absent', () => {
    const payload = { id: makeId(0xaa), type: 'DAEJAK_MAIN' };
    const result = parsePayloadTopology(payload);
    expect(result.gateway.declaredCategory).toBeNull();
  });

  it('gateway declaredCategory is null when value is not a valid category', () => {
    const payload = { id: makeId(0xaa), type: 'DAEJAK_MAIN', cat: 'invalid-cat' };
    const result = parsePayloadTopology(payload);
    expect(result.gateway.declaredCategory).toBeNull();
  });

  it('child declaredCategory is populated from child.cat when valid', () => {
    const payload = {
      id: makeId(0x11),
      type: 'DAEJAK_MAIN',
      info: { devices: [{ id: makeId(0x22), type: 'DAEJAK_VM', cat: 'sensor' }] },
    };
    const result = parsePayloadTopology(payload);
    expect(result.children[0]!.declaredCategory).toBe('sensor');
  });

  it('child declaredCategory is null when absent', () => {
    const payload = {
      id: makeId(0x11),
      type: 'DAEJAK_MAIN',
      info: { devices: [{ id: makeId(0x22), type: 'DAEJAK_VM' }] },
    };
    const result = parsePayloadTopology(payload);
    expect(result.children[0]!.declaredCategory).toBeNull();
  });

  it('child declaredCategory is null for invalid value', () => {
    const payload = {
      id: makeId(0x11),
      type: 'DAEJAK_MAIN',
      info: { devices: [{ id: makeId(0x22), type: 'DAEJAK_VM', cat: 'robot' }] },
    };
    const result = parsePayloadTopology(payload);
    expect(result.children[0]!.declaredCategory).toBeNull();
  });

  it('gateway firmware code DAEJAK_MAIN_V1 resolves deviceTypeId (gateway category)', () => {
    const payload = { id: makeId(0xaa), type: 'DAEJAK_MAIN_V1', cat: 'gateway' };
    const result = parsePayloadTopology(payload);
    expect(result.gateway.deviceTypeId).toBe('modules-main');
  });

  // -------------------------------------------------------------------------
  // Single-object roster (deviceCNT===1 — CBOR collapses 1-element roster)
  // -------------------------------------------------------------------------

  it('parses a single-object info.devices (live MODULES_VM piggybacked child)', () => {
    // Real payload shape when deviceCNT===1: info.devices is a bare object, not [].
    const vmId = [13, 0, 6, 0, 15, 83, 85, 83, 57, 54, 48, 45];
    const payload = {
      id: new Uint8Array(12).fill(0x2e),
      type: 'MODULES_MAIN',
      info: {
        deviceCNT: 1,
        devices: { id: vmId, type: 'MODULES_VM', busIndex: 0 }, // single object, not array
      },
    };
    const result = parsePayloadTopology(payload);
    expect(result.children).toHaveLength(1);
    expect(result.children[0]!.firmwareTypeCode).toBe('MODULES_VM');
    expect(result.children[0]!.deviceTypeId).toBe('modules-vm');
    expect(result.children[0]!.idHex).toBe(
      vmId.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase(),
    );
  });

  it('parses a two-element info.devices array without regression', () => {
    const payload = {
      id: new Uint8Array(12).fill(0x01),
      type: 'DAEJAK_MAIN',
      info: {
        devices: [
          { id: new Uint8Array(12).fill(0x02), type: 'DAEJAK_VM' },
          { id: new Uint8Array(12).fill(0x03), type: 'MODULES_VM' },
        ],
      },
    };
    const result = parsePayloadTopology(payload);
    expect(result.children).toHaveLength(2);
    expect(result.children[0]!.firmwareTypeCode).toBe('DAEJAK_VM');
    expect(result.children[1]!.firmwareTypeCode).toBe('MODULES_VM');
  });

  it('returns empty children when no roster field is present', () => {
    const payload = { id: new Uint8Array(12).fill(0xaa), type: 'DAEJAK_MAIN' };
    const result = parsePayloadTopology(payload);
    expect(result.children).toHaveLength(0);
  });

  it('full representative DAEJAK_MAIN NBIRTH with mixed DAEJAK_VM + MODULES_VM children', () => {
    const gatewayId = makeId(0xaa);
    const child1Id = makeId(0x11);
    const child2Id = makeId(0x22);
    const child3Id = makeId(0x33);

    const payload = {
      id: gatewayId,
      type: 'DAEJAK_MAIN',
      info: {
        devices: [
          { id: child1Id, type: 'DAEJAK_VM', addr: 1 },
          { id: child2Id, type: 'DAEJAK_VM', addr: 2 },
          { id: child3Id, type: 'MODULES_VM', addr: 3 },
        ],
      },
    };

    const result = parsePayloadTopology(payload);

    expect(result.gateway.idHex).toBe(expectedHex(0xaa));
    expect(result.gateway.label).toBe('DAEJAK_MAIN');

    expect(result.children).toHaveLength(3);

    expect(result.children[0]!.idHex).toBe(expectedHex(0x11));
    expect(result.children[0]!.deviceTypeId).toBe('modules-vm');
    expect(result.children[0]!.label).toBe('DAEJAK_VM');

    expect(result.children[1]!.idHex).toBe(expectedHex(0x22));
    expect(result.children[1]!.deviceTypeId).toBe('modules-vm');

    expect(result.children[2]!.idHex).toBe(expectedHex(0x33));
    expect(result.children[2]!.deviceTypeId).toBe('modules-vm');
    expect(result.children[2]!.label).toBe('MODULES_VM');
  });
});
