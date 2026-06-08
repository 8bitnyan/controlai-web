import { describe, expect, it } from 'vitest';
import { normalizeFirmwareCode, firmwareSignatureHash } from '../firmware-signature';

describe('normalizeFirmwareCode', () => {
  it('uppercases and trims', () => {
    expect(normalizeFirmwareCode('  modules_main  ')).toBe('MODULES_MAIN');
  });

  it('strips a single trailing _V<n> suffix', () => {
    expect(normalizeFirmwareCode('MODULES_MAIN_V1')).toBe('MODULES_MAIN');
    expect(normalizeFirmwareCode('MODULES_MAIN_V12')).toBe('MODULES_MAIN');
  });

  it('strips a single trailing -V<n> suffix', () => {
    expect(normalizeFirmwareCode('MODULES_INCLINO-V2')).toBe('MODULES_INCLINO');
  });

  it('collapses MODULES_MAIN and MODULES_MAIN_V1 to the same normalized value', () => {
    expect(normalizeFirmwareCode('MODULES_MAIN')).toBe(normalizeFirmwareCode('MODULES_MAIN_V1'));
  });

  it('leaves codes without a trailing version suffix unchanged', () => {
    expect(normalizeFirmwareCode('MODULES_VM')).toBe('MODULES_VM');
  });

  it('handles lowercase input with suffix', () => {
    expect(normalizeFirmwareCode('modules_vm_v3')).toBe('MODULES_VM');
  });

  it('only strips one trailing suffix (not nested double suffix)', () => {
    // MODULES_MAIN_V1_V2 → strip _V2 → MODULES_MAIN_V1
    expect(normalizeFirmwareCode('MODULES_MAIN_V1_V2')).toBe('MODULES_MAIN_V1');
  });
});

describe('firmwareSignatureHash', () => {
  it('returns exactly 16 lowercase hex characters', () => {
    const hash = firmwareSignatureHash('MODULES_VM', 'sensor');
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('is stable for the same inputs', () => {
    const h1 = firmwareSignatureHash('MODULES_VM', 'sensor');
    const h2 = firmwareSignatureHash('MODULES_VM', 'sensor');
    expect(h1).toBe(h2);
  });

  it('differs across categories', () => {
    const sensor = firmwareSignatureHash('MODULES_MAIN', 'sensor');
    const gateway = firmwareSignatureHash('MODULES_MAIN', 'gateway');
    expect(sensor).not.toBe(gateway);
  });

  it('is suffix-insensitive: MODULES_MAIN and MODULES_MAIN_V1 produce the same hash', () => {
    const h1 = firmwareSignatureHash('MODULES_MAIN', 'sensor');
    const h2 = firmwareSignatureHash('MODULES_MAIN_V1', 'sensor');
    expect(h1).toBe(h2);
  });

  it('is suffix-insensitive for -V2 dash variant', () => {
    const h1 = firmwareSignatureHash('MODULES_INCLINO', 'sensor');
    const h2 = firmwareSignatureHash('MODULES_INCLINO-V2', 'sensor');
    expect(h1).toBe(h2);
  });

  it('differs for genuinely different firmware codes', () => {
    const h1 = firmwareSignatureHash('MODULES_VM', 'sensor');
    const h2 = firmwareSignatureHash('MODULES_INCLINO', 'sensor');
    expect(h1).not.toBe(h2);
  });
});
