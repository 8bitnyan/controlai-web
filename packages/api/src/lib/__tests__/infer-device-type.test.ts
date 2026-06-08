import { describe, expect, it } from 'vitest';
import { buildPrefillFromSignal } from '../infer-device-type';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Minimal dummy child object — just needs to be a truthy array element. */
const DUMMY_CHILD = { id: 'child-1', type: 'SOME_SENSOR' };

describe('buildPrefillFromSignal', () => {
  // -------------------------------------------------------------------------
  // Guard: missing firmware type
  // -------------------------------------------------------------------------

  it('throws when type is absent', () => {
    expect(() => buildPrefillFromSignal({})).toThrow(/firmware type code/i);
  });

  it('throws when type is blank', () => {
    expect(() => buildPrefillFromSignal({ type: '   ' })).toThrow(/firmware type code/i);
  });

  it('throws when type is null', () => {
    expect(() => buildPrefillFromSignal({ type: null })).toThrow(/firmware type code/i);
  });

  // -------------------------------------------------------------------------
  // Sensor: facts-only — NO guessed units/range/defaultSignal
  // -------------------------------------------------------------------------

  it('sensor has no defaultSignal in prefill', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_VM' });
    expect(prefill.category).toBe('sensor');
    expect(prefill).not.toHaveProperty('defaultSignal');
  });

  it('sensor DAEJAK_INCLINO → no defaultSignal', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_INCLINO' });
    expect(prefill).not.toHaveProperty('defaultSignal');
  });

  it('unknown firmware code → sensor, no defaultSignal', () => {
    const prefill = buildPrefillFromSignal({ type: 'UNKNOWN_SENSOR_XYZ' });
    expect(prefill.category).toBe('sensor');
    expect(prefill).not.toHaveProperty('defaultSignal');
  });

  it('sensor → ports is empty array', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_VM' });
    expect(prefill.ports).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // Gateway: non-empty children → gateway category, no defaultSignal
  // -------------------------------------------------------------------------

  it('gateway with children → category gateway, no defaultSignal', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_MAIN', children: [DUMMY_CHILD] });
    expect(prefill.category).toBe('gateway');
    expect(prefill).not.toHaveProperty('defaultSignal');
  });

  it('gateway → has rs485-bus port (in, accepts rs485-uplink)', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_MAIN', children: [DUMMY_CHILD] });
    const rs485 = prefill.ports.find((p) => p.portType === 'rs485-bus');
    expect(rs485).toBeDefined();
    expect(rs485?.direction).toBe('in');
    expect(rs485?.accepts).toContain('rs485-uplink');
    expect(rs485?.maxCount).toBe(16);
  });

  it('gateway → has mqtt-topic port (out, provides mqtt-stream)', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_MAIN', children: [DUMMY_CHILD] });
    const mqtt = prefill.ports.find((p) => p.portType === 'mqtt-topic');
    expect(mqtt).toBeDefined();
    expect(mqtt?.direction).toBe('out');
    expect(mqtt?.provides).toContain('mqtt-stream');
    expect(mqtt?.maxCount).toBe(1);
  });

  it('empty children array → treated as sensor (not gateway)', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_MAIN', children: [] });
    expect(prefill.category).toBe('sensor');
  });

  // -------------------------------------------------------------------------
  // id generation
  // -------------------------------------------------------------------------

  it('id is auto-<kebab(normalizedCode)> for sensor', () => {
    const prefill = buildPrefillFromSignal({ type: 'MODULES_INCLINO' });
    expect(prefill.id).toBe('auto-modules-inclino');
  });

  it('id is auto-<kebab(normalizedCode)> for gateway', () => {
    const prefill = buildPrefillFromSignal({ type: 'MODULES_MAIN', children: [DUMMY_CHILD] });
    expect(prefill.id).toBe('auto-modules-main');
  });

  it('id collapses version suffix in the slug', () => {
    const prefill = buildPrefillFromSignal({ type: 'MODULES_INCLINO_V1' });
    expect(prefill.id).toBe('auto-modules-inclino');
  });

  it('id matches the schema regex /^[a-z][a-z0-9-]*$/', () => {
    const prefill = buildPrefillFromSignal({ type: 'MODULES_VM' });
    expect(prefill.id).toMatch(/^[a-z][a-z0-9-]*$/);
  });

  // -------------------------------------------------------------------------
  // firmwareTypeIds
  // -------------------------------------------------------------------------

  it('firmwareTypeIds contains the normalized code', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_TILT_V1' });
    expect(prefill.firmwareTypeIds).toContain('DAEJAK_TILT');
  });

  // -------------------------------------------------------------------------
  // Display name / manufacturer / model
  // -------------------------------------------------------------------------

  it('displayName is title-cased from the firmware code', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_TILT' });
    expect(prefill.displayName).toBe('Daejak Tilt');
  });

  it('manufacturer is the first token', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_TILT' });
    expect(prefill.manufacturer).toBe('DAEJAK');
  });

  it('model is remaining tokens joined', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_TILT' });
    expect(prefill.model).toBe('TILT');
  });

  it('manufacturer falls back to Unknown when code has no tokens', () => {
    const prefill = buildPrefillFromSignal({ type: '_' });
    expect(prefill.manufacturer).toBe('Unknown');
  });

  // -------------------------------------------------------------------------
  // visual
  // -------------------------------------------------------------------------

  it('sensor visual.iconRef is gauge', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_VM' });
    expect(prefill.visual.iconRef).toBe('gauge');
  });

  it('gateway visual.iconRef is router', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_MAIN', children: [DUMMY_CHILD] });
    expect(prefill.visual.iconRef).toBe('router');
  });

  it('accentColor is valid #rrggbb', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_VM' });
    expect(prefill.visual.accentColor).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('accentColor is deterministic (same code → same color)', () => {
    const c1 = buildPrefillFromSignal({ type: 'DAEJAK_VM' }).visual.accentColor;
    const c2 = buildPrefillFromSignal({ type: 'DAEJAK_VM' }).visual.accentColor;
    expect(c1).toBe(c2);
  });

  // -------------------------------------------------------------------------
  // registrationHints / constraints
  // -------------------------------------------------------------------------

  it('registrationHints.autoMatchSignature is the normalized code', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_TILT_V1' });
    expect(prefill.registrationHints.autoMatchSignature).toBe('DAEJAK_TILT');
  });

  it('constraints.minIntervalMs is 100', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_VM' });
    expect(prefill.constraints.minIntervalMs).toBe(100);
  });

  // -------------------------------------------------------------------------
  // Explicit category overrides children-count heuristic
  // -------------------------------------------------------------------------

  it('explicit category:gateway overrides empty children (produces gateway manifest)', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_MAIN', category: 'gateway' });
    expect(prefill.category).toBe('gateway');
    expect(prefill).not.toHaveProperty('defaultSignal');
  });

  it('explicit category:sensor overrides non-empty children (produces sensor)', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_TILT', children: [DUMMY_CHILD], category: 'sensor' });
    expect(prefill.category).toBe('sensor');
    expect(prefill.ports).toEqual([]);
  });

  it('explicit category:gateway → iconRef router and fixed ports', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_MAIN_V1', category: 'gateway' });
    expect(prefill.visual.iconRef).toBe('router');
    expect(prefill.ports.length).toBeGreaterThan(0);
  });

  it('explicit category:sensor → iconRef gauge', () => {
    const prefill = buildPrefillFromSignal({ type: 'DAEJAK_VM', category: 'sensor', children: [DUMMY_CHILD] });
    expect(prefill.visual.iconRef).toBe('gauge');
  });
});
