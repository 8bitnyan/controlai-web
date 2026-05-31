import { describe, it, expect } from 'vitest';
import { parseInboundEvent } from '../manager.js';
import { encode } from 'cbor-x';

const GATEWAY_ID_BYTES = [44,0,74,0,19,81,53,50,48,54,52,56];  // 2C004A001351353230363438
const CHILD_ID_BYTES   = [11,0,3,0,15,83,85,83,57,54,48,45];   // 0B0003000F5355533936302D

describe('parseInboundEvent — real DAEJAK firmware payloads', () => {
  it('NBIRTH from DAEJAK_MAIN: tags source=board, lists piggybacked DAEJAK_VM child with hex hwid', () => {
    const payload = encode({
      id: Buffer.from(GATEWAY_ID_BYTES),
      type: 'DAEJAK_MAIN',
      version: 66048,
      state: 'RUNNING',
      stateMSG: 'Normal',
      info: {
        ip: 1210558656,
        deviceCNT: 1,
        devices: [
          {
            id: Buffer.from(CHILD_ID_BYTES),
            type: 'DAEJAK_VM',
            busIndex: 0,
            deviceIndex: 0,
            failCNT: 0,
            periodSec: 0,
            lastEpoch: 0,
            deviceState: 0,
            forcePoll: false,
          },
        ],
      },
    }) as Uint8Array;
    const evt = parseInboundEvent({
      topic: 'modules/sg-1/NBIRTH/2C004A001351353230363438',
      payload: Buffer.from(payload),
      siteGroupId: 'sg-1',
      gatewayClientId: 'gw-simulated',
    });
    expect(evt).not.toBeNull();
    expect(evt!.source).toBe('board');
    expect(evt!.msgType).toBe('NBIRTH');
    expect(evt!.children).toHaveLength(1);
    const c = evt!.children![0] as Record<string, unknown>;
    expect(c.type).toBe('DAEJAK_VM');
    expect(c.idHex).toBe('0B0003000F5355533936302D');
    expect(evt!.payloadSummary).toContain('+1 children');
  });

  it('DDATA from DAEJAK_VM: flattens info channels into <hwid>:<channel> readings', () => {
    const payload = encode({
      id: Buffer.from(CHILD_ID_BYTES),
      parentID: Buffer.from(GATEWAY_ID_BYTES),
      type: 'DAEJAK_VM',
      version: 65536,
      state: 'MEASURING',
      stateMSG: 'OK',
      info: {
        angX: 0.5877, angY: -0.8888, angZ: 88.928,
        accX: 0.0100, accY: -0.0154, accZ: 0.9930,
        temp: 28.196, kine: 0.1788,
      },
    }) as Uint8Array;
    const evt = parseInboundEvent({
      topic: 'modules/sg-1/DDATA/2C004A001351353230363438',
      payload: Buffer.from(payload),
      siteGroupId: 'sg-1',
      gatewayClientId: 'gw-simulated',
    });
    expect(evt).not.toBeNull();
    expect(evt!.source).toBe('board');
    expect(evt!.msgType).toBe('DDATA');
    expect(evt!.readings).toHaveLength(8);
    const ids = evt!.readings!.map((r) => r.sensorId).sort();
    expect(ids).toEqual([
      '0B0003000F5355533936302D:accX',
      '0B0003000F5355533936302D:accY',
      '0B0003000F5355533936302D:accZ',
      '0B0003000F5355533936302D:angX',
      '0B0003000F5355533936302D:angY',
      '0B0003000F5355533936302D:angZ',
      '0B0003000F5355533936302D:kine',
      '0B0003000F5355533936302D:temp',
    ]);
    const angX = evt!.readings!.find((r) => r.sensorId.endsWith(':angX'))!;
    expect(angX.value).toBeCloseTo(0.5877, 3);
  });

  it("simulator-format NDATA: tags source=sim (type='MAIN')", () => {
    const payload = encode({
      id: Buffer.from('cmpqntlha000', 'utf8'),
      type: 'MAIN',
      version: 1,
      state: 'NORMAL',
      stateMSG: 'Online',
      info: {},
      readings: [{ sensorId: 'af6b1bb6-29ed-4b9e-9b85-828e79c7f371', value: 50.5, ts: Date.now() }],
    }) as Uint8Array;
    const evt = parseInboundEvent({
      topic: 'modules/sg-1/NDATA/gw-5b8a33a3',
      payload: Buffer.from(payload),
      siteGroupId: 'sg-1',
      gatewayClientId: 'gw-5b8a33a3',
    });
    expect(evt!.source).toBe('sim');
    expect(evt!.readings).toHaveLength(1);
    expect(evt!.readings![0]!.sensorId).toBe('af6b1bb6-29ed-4b9e-9b85-828e79c7f371');
  });
});
