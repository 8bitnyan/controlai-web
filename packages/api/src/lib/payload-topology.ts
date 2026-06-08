import { type DeviceType } from '@controlai-web/shared-types';
import { firmwareToDeviceTypeId } from './registration-matcher';

const VALID_CATEGORIES: ReadonlySet<string> = new Set([
  'sensor', 'gateway', 'broker', 'ingest', 'tsdb', 'monitoring',
]);

function parseDeclaredCategory(raw: unknown): DeviceType['category'] | null {
  if (typeof raw !== 'string') return null;
  const lower = raw.toLowerCase();
  return VALID_CATEGORIES.has(lower) ? (lower as DeviceType['category']) : null;
}

export interface GatewaySpec {
  /** 24-char uppercase hex from the payload `id` field, or null when absent/unrecognized. */
  idHex: string | null;
  /** Firmware type code from `payload.type`, e.g. `'DAEJAK_MAIN'`. */
  firmwareTypeCode: string | null;
  /** Resolved device-type manifest id, or null when the firmware code is not registered. */
  deviceTypeId: string | null;
  /** Human-readable label: firmware type code when present, otherwise `'Gateway'`. */
  label: string;
  /** Explicit category declared by the firmware payload (`p.cat` or `p.category`), or null when absent/invalid. */
  declaredCategory?: DeviceType['category'] | null;
}

export interface ChildSpec {
  /** 24-char uppercase hex from the child's `id` field. Only children with a valid id are included. */
  idHex: string;
  /** Firmware type code from `child.type`, e.g. `'DAEJAK_VM'` or `'MODULES_VM'`. */
  firmwareTypeCode: string | null;
  /** Resolved device-type manifest id, or null when the firmware code is unknown. */
  deviceTypeId: string | null;
  /** Human-readable label: firmware type code when present, otherwise first 8 chars of idHex. */
  label: string;
  /** Explicit category declared by the firmware payload (`child.cat` or `child.category`), or null when absent/invalid. */
  declaredCategory?: DeviceType['category'] | null;
}

export interface PayloadTopology {
  gateway: GatewaySpec;
  children: ChildSpec[];
}

/**
 * Convert a CBOR-decoded `id` field (any of its wire shapes) to a 24-char
 * uppercase hex string (12 bytes), or null when the input is not recognized.
 *
 * Supported shapes:
 *   - Uint8Array / Buffer (Node extends Uint8Array)
 *   - { type: 'Buffer', data: number[] }  (JSON re-serialized Buffer)
 *   - number[]  (naive JSON array of byte values)
 */
function idToHex(id: unknown): string | null {
  let bytes: number[] | null = null;

  if (id instanceof Uint8Array) {
    bytes = Array.from(id);
  } else if (
    id &&
    typeof id === 'object' &&
    !Array.isArray(id) &&
    (id as { type?: unknown }).type === 'Buffer' &&
    Array.isArray((id as { data?: unknown[] }).data)
  ) {
    bytes = (id as { data: number[] }).data;
  } else if (
    Array.isArray(id) &&
    id.every((n) => typeof n === 'number' && n >= 0 && n <= 255)
  ) {
    bytes = id as number[];
  }

  if (!bytes || bytes.length !== 12) return null;
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function toRoster(v: unknown): unknown[] | null {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return [v];
  return null;
}

function extractRawChildren(payload: Record<string, unknown>): unknown[] {
  const info =
    payload.info && typeof payload.info === 'object'
      ? (payload.info as Record<string, unknown>)
      : null;

  return (
    toRoster(info?.devices) ??
    toRoster(payload.children) ??
    toRoster(payload.devices) ??
    toRoster(payload.modules) ??
    []
  );
}

/**
 * Parse a main-board NBIRTH `payload` (decoded CBOR object) into a gateway +
 * child node topology.
 *
 * The gateway is the board that published the NBIRTH. Children are enumerated
 * from `payload.info.devices[]` (DAEJAK_MAIN canonical location) with
 * fall-through to `payload.children[]`, `payload.devices[]`, and
 * `payload.modules[]`. Children whose `id` cannot be converted to a valid
 * 12-byte hex string are silently dropped.
 *
 * `deviceTypeId` for both gateway and children is resolved via the device-type
 * registry (same logic as `proposeRegistrationMatch`): returns null when the
 * firmware code is not registered.
 */
export function parsePayloadTopology(payload: unknown): PayloadTopology {
  const p: Record<string, unknown> =
    payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};

  const gatewayIdHex = idToHex(p.id);
  const gatewayFirmwareCode =
    typeof p.type === 'string' && p.type.length > 0 ? p.type : null;
  const gatewayDeclaredCategory = parseDeclaredCategory(p.cat ?? p.category);

  const gateway: GatewaySpec = {
    idHex: gatewayIdHex,
    firmwareTypeCode: gatewayFirmwareCode,
    deviceTypeId: gatewayFirmwareCode
      ? firmwareToDeviceTypeId(gatewayFirmwareCode, gatewayDeclaredCategory ?? undefined)
      : null,
    label: gatewayFirmwareCode ?? 'Gateway',
    declaredCategory: gatewayDeclaredCategory,
  };

  const rawChildren = extractRawChildren(p);
  const children: ChildSpec[] = [];

  for (const raw of rawChildren) {
    if (!raw || typeof raw !== 'object') continue;
    const child = raw as Record<string, unknown>;
    const idHex = idToHex(child.id);
    if (!idHex) continue;

    const firmwareTypeCode =
      typeof child.type === 'string' && child.type.length > 0 ? child.type : null;
    const childDeclaredCategory = parseDeclaredCategory(child.cat ?? child.category);

    children.push({
      idHex,
      firmwareTypeCode,
      deviceTypeId: firmwareTypeCode
        ? firmwareToDeviceTypeId(firmwareTypeCode, childDeclaredCategory ?? undefined)
        : null,
      label: firmwareTypeCode ?? idHex.slice(0, 8),
      declaredCategory: childDeclaredCategory,
    });
  }

  return { gateway, children };
}
