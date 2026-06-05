import { describe, expect, it } from 'vitest';
import { normalizeDecodedInbound } from '../inbound-normalizer';

describe('normalizeDecodedInbound', () => {
  it('returns null for a non-modules topic', () => {
    const result = normalizeDecodedInbound(
      { type: 'MAIN' },
      { topic: 'spBv1.0/group/NDATA/client', siteGroupId: 'sg1' },
    );
    expect(result).toBeNull();
  });

  it('returns null for a too-short modules topic', () => {
    const result = normalizeDecodedInbound(
      undefined,
      { topic: 'modules/x/NDATA', siteGroupId: 'sg1' },
    );
    expect(result).toBeNull();
  });

  it('sim NDATA: source=sim and readings preserved from decoded.readings[]', () => {
    const result = normalizeDecodedInbound(
      {
        type: 'MAIN',
        readings: [{ sensorId: 'node-1', value: 2, ts: 1_000_000 }],
      },
      { topic: 'modules/x/NDATA/gw1', siteGroupId: 'sg1', ts: 5000 },
    );
    expect(result).not.toBeNull();
    expect(result!.source).toBe('sim');
    expect(result!.readings).toHaveLength(1);
    expect(result!.readings![0]!.sensorId).toBe('node-1');
    expect(result!.msgType).toBe('NDATA');
    expect(result!.clientId).toBe('gw1');
    expect(result!.siteGroupId).toBe('sg1');
  });

  it('board DDATA: source=board, readings extracted from decoded.info via hwid:channel', () => {
    // Build a 12-byte id for hwid 0D000600000000000000000F (arbitrary valid hex)
    const idBytes = [0x0d, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0f];
    const result = normalizeDecodedInbound(
      {
        type: 'DAEJAK_VM',
        id: idBytes,
        info: { angX: 0.5, angY: -1.2, label: 'skip-string' },
      },
      { topic: 'modules/x/DDATA/clientA', siteGroupId: 'sgBoard', ts: 9000 },
    );
    expect(result).not.toBeNull();
    expect(result!.source).toBe('board');
    // Two numeric channels (angX, angY); string label is skipped
    expect(result!.readings).toHaveLength(2);
    const expectedHwid = '0D000600000000000000000F';
    const sensorIds = result!.readings!.map((r) => r.sensorId);
    expect(sensorIds).toContain(`${expectedHwid}:angX`);
    expect(sensorIds).toContain(`${expectedHwid}:angY`);
    const angX = result!.readings!.find((r) => r.sensorId === `${expectedHwid}:angX`);
    expect(angX!.value).toBe(0.5);
  });

  it('unknown type defaults to source=board', () => {
    const result = normalizeDecodedInbound(
      { type: 'SOME_OTHER_FIRMWARE' },
      { topic: 'modules/x/NBIRTH/gw2', siteGroupId: 'sg2' },
    );
    expect(result).not.toBeNull();
    expect(result!.source).toBe('board');
  });

  it('undefined decoded still returns an event with default source=board', () => {
    const result = normalizeDecodedInbound(
      undefined,
      { topic: 'modules/x/NDATA/gw3', siteGroupId: 'sg3' },
    );
    expect(result).not.toBeNull();
    expect(result!.source).toBe('board');
    expect(result!.readings).toBeUndefined();
  });
});
