/**
 * Unit tests for extractChildren — the function that turns a decoded gateway
 * payload into individual child-device entries. Covers the single-object
 * (deviceCNT===1 CBOR collapse) and array-roster cases.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stub every module-level dependency so we can import mqtt-manager in isolation.
vi.mock('mqtt', () => ({ default: { connect: vi.fn(() => ({ on: vi.fn(), subscribe: vi.fn(), end: vi.fn(), reconnect: vi.fn() })) } }));
vi.mock('../sse-fanout', () => ({ sseFanout: { emit: vi.fn(), subscriberCount: vi.fn() } }));
vi.mock('../redis-writer', () => ({ writeMessage: vi.fn() }));
vi.mock('../last-value-cache', () => ({ recordLast: vi.fn() }));
vi.mock('@controlai-web/api', () => ({ getPoolId: vi.fn(), descendantsOfPool: vi.fn() }));
vi.mock('@controlai-web/db', () => ({ prisma: {} }));
vi.mock('@controlai-web/shared-types', () => ({ normalizeDecodedInbound: (x: unknown) => x }));

function hex(bytes: number[]) {
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

const VM_ID = [13, 0, 6, 0, 15, 83, 85, 83, 57, 54, 48, 45];
const VM_HEX = hex(VM_ID);

describe('extractChildren', () => {
  let extractChildren: (parsed: unknown, parentHwid: string) => Array<{ hwid: string; snippet: Record<string, unknown> }>;

  beforeEach(async () => {
    vi.resetModules();
    const mod = await import('../mqtt-manager');
    extractChildren = mod.extractChildren;
  });

  it('handles single-object info.devices (deviceCNT===1 CBOR collapse)', () => {
    const payload = {
      id: [0x2e, 0x00, 0x42, 0x00],
      type: 'MODULES_MAIN',
      info: {
        deviceCNT: 1,
        devices: { id: VM_ID, type: 'MODULES_VM', busIndex: 0 },
      },
    };
    const result = extractChildren(payload, 'PARENTHEX');
    expect(result).toHaveLength(1);
    expect(result[0]!.hwid).toBe(VM_HEX);
    expect(result[0]!.snippet.type).toBe('MODULES_VM');
    expect(result[0]!.snippet._parentHwid).toBe('PARENTHEX');
  });

  it('handles array info.devices with 2 children (regression)', () => {
    const payload = {
      type: 'MODULES_MAIN',
      info: {
        deviceCNT: 2,
        devices: [
          { id: [1, 2, 3, 4], type: 'MODULES_VM', busIndex: 0 },
          { id: [5, 6, 7, 8], type: 'MODULES_SENSOR', busIndex: 1 },
        ],
      },
    };
    const result = extractChildren(payload, 'GW');
    expect(result).toHaveLength(2);
    expect(result[0]!.snippet.type).toBe('MODULES_VM');
    expect(result[1]!.snippet.type).toBe('MODULES_SENSOR');
    expect(result.every((r) => r.snippet._parentHwid === 'GW')).toBe(true);
  });

  it('returns [] when no roster fields are present', () => {
    const result = extractChildren({ type: 'MODULES_MAIN', info: { deviceCNT: 0 } }, 'GW');
    expect(result).toHaveLength(0);
  });

  it('returns [] for null / non-object input', () => {
    expect(extractChildren(null, 'GW')).toHaveLength(0);
    expect(extractChildren('string', 'GW')).toHaveLength(0);
  });

  it('handles single-object top-level children field', () => {
    const payload = { type: 'SOME_GW', children: { id: [0xaa, 0xbb], type: 'MODULES_VM' } };
    const result = extractChildren(payload, 'GW2');
    expect(result).toHaveLength(1);
    expect(result[0]!.snippet.type).toBe('MODULES_VM');
    expect(result[0]!.snippet._parentHwid).toBe('GW2');
  });
});
