import { createHash } from 'node:crypto';
import type { DeviceType } from '@controlai-web/shared-types';
import { normalizeFirmwareCode } from './firmware-signature';

// ---------------------------------------------------------------------------
// Input shape
// ---------------------------------------------------------------------------

/**
 * A single already-selected signal node passed to the prefill builder.
 * The caller (procedure) is responsible for selecting which node to describe
 * (the gateway itself or one of its children) via `parsePayloadTopology`.
 */
export interface BuildPrefillInput {
  /** Firmware type code (e.g. 'DAEJAK_VM', 'DAEJAK_MAIN'). Required — throws if absent. */
  type?: string | null;
  /**
   * Non-empty array means the node is a gateway (has child devices).
   * Pass the children returned by `parsePayloadTopology` for a gateway node,
   * or omit / pass `[]` for a sensor child.
   */
  children?: unknown[];
  /**
   * Explicit category declared by the firmware payload. When provided, this
   * takes precedence over the children-count heuristic.
   */
  category?: DeviceType['category'];
}

// ---------------------------------------------------------------------------
// Result shape
// ---------------------------------------------------------------------------

/**
 * Facts-only partial prefill for the device-type builder.
 *
 * Sensors intentionally omit `defaultSignal` — the human fills units/range
 * in the builder. No guessing is performed.
 */
export interface BuildPrefillResult {
  id: string;
  displayName: string;
  manufacturer: string;
  model: string;
  category: DeviceType['category'];
  firmwareTypeIds: string[];
  ports: DeviceType['ports'];
  visual: { iconRef: string; accentColor: string };
  registrationHints: { autoMatchSignature: string; expectedChildTypeIds: string[] };
  constraints: { minIntervalMs: number };
  datasheet: { certifications: [] };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Converts a normalized firmware code to a kebab-slug valid for device-type ids.
 * Replaces underscores with hyphens, lowercases, strips any character that is
 * not alphanumeric or a hyphen, collapses consecutive hyphens.
 */
function toKebabSlug(normalizedCode: string): string {
  return normalizedCode
    .toLowerCase()
    .replace(/_/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Title-cases each word in a firmware code (split on `_` and space).
 * Example: 'DAEJAK_TILT' → 'Daejak Tilt'.
 */
function toTitleCase(code: string): string {
  return code
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Deterministic accent color derived from the firmware code string.
 * Uses SHA-256 and takes 3 bytes → valid `#rrggbb` hex.
 */
function accentColorFromCode(code: string): string {
  const hash = createHash('sha256').update(code).digest('hex');
  const r = hash.slice(0, 2);
  const g = hash.slice(2, 4);
  const b = hash.slice(4, 6);
  return `#${r}${g}${b}`;
}

// ---------------------------------------------------------------------------
// Gateway ports — mirrors modules-main exactly
// ---------------------------------------------------------------------------

const GATEWAY_PORTS: DeviceType['ports'] = [
  {
    id: 'rs485-1',
    direction: 'in',
    portType: 'rs485-bus',
    maxCount: 16,
    provides: [],
    accepts: ['rs485-uplink'],
  },
  {
    id: 'mqtt-out',
    direction: 'out',
    portType: 'mqtt-topic',
    maxCount: 1,
    provides: ['mqtt-stream'],
    accepts: [],
  },
];

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Builds a facts-only partial prefill manifest from a single firmware signal node.
 *
 * NEVER guesses units, range, or signal characteristics. Sensors get no
 * `defaultSignal` — the human fills those in the builder.
 *
 * Throws when `input.type` is absent or blank (no firmware code → cannot build).
 *
 * The returned object is NOT DeviceTypeSchema-parsed because sensors intentionally
 * lack `defaultSignal`. The caller stamps `firmwareSigHash` and `source` after
 * resolving id collisions.
 */
export function buildPrefillFromSignal(input: BuildPrefillInput): BuildPrefillResult {
  if (!input.type || !input.type.trim()) {
    throw new Error('buildPrefillFromSignal: firmware type code is required but was absent or blank');
  }

  const rawCode = input.type.trim();
  const normalized = normalizeFirmwareCode(rawCode) || rawCode.toUpperCase();

  // Category: prefer explicit declaration, fall back to children-count heuristic
  const category: DeviceType['category'] = input.category
    ? input.category
    : Array.isArray(input.children) && input.children.length > 0
      ? 'gateway'
      : 'sensor';
  const isGateway = category === 'gateway';

  // id: auto-<kebab(normalizedCode)>
  const slug = toKebabSlug(normalized);
  const id = `auto-${slug}`;

  // Display name and identity tokens
  const words = normalized.split(/[_-]+/).filter(Boolean);
  const displayName = toTitleCase(normalized) || rawCode;
  const manufacturer = words[0] ?? 'Unknown';
  const model = words.length > 1 ? words.slice(1).join(' ') : rawCode;

  // firmwareTypeIds: normalized code (original if normalization produced empty)
  const firmwareTypeIds = [normalized];

  // visual
  const iconRef = isGateway ? 'router' : 'gauge';
  const accentColor = accentColorFromCode(normalized);

  return {
    id,
    displayName,
    manufacturer,
    model,
    category,
    firmwareTypeIds,
    ports: isGateway ? GATEWAY_PORTS : [],
    visual: { iconRef, accentColor },
    registrationHints: { autoMatchSignature: normalized, expectedChildTypeIds: [] },
    constraints: { minIntervalMs: 100 },
    datasheet: { certifications: [] },
  };
}
