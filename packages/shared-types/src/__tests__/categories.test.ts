import { describe, it, expect } from 'vitest';
import { INFRA_CATEGORIES, isInfraDeviceType, isSensorlikeDeviceType } from '../device-types/categories';

// Import side-effects so the code-registry is populated with built-in manifests.
import '../device-types/index';

describe('INFRA_CATEGORIES', () => {
  it('contains the four infra categories', () => {
    expect(INFRA_CATEGORIES.has('broker')).toBe(true);
    expect(INFRA_CATEGORIES.has('ingest')).toBe(true);
    expect(INFRA_CATEGORIES.has('tsdb')).toBe(true);
    expect(INFRA_CATEGORIES.has('monitoring')).toBe(true);
  });

  it('does not contain sensor or gateway', () => {
    expect(INFRA_CATEGORIES.has('sensor')).toBe(false);
    expect(INFRA_CATEGORIES.has('gateway')).toBe(false);
  });
});

describe('isInfraDeviceType', () => {
  it('returns true for broker device type', () => {
    expect(isInfraDeviceType('core-generic-broker')).toBe(true);
  });

  it('returns true for ingest device type', () => {
    expect(isInfraDeviceType('core-generic-ingest')).toBe(true);
  });

  it('returns true for tsdb device type', () => {
    expect(isInfraDeviceType('core-generic-tsdb')).toBe(true);
  });

  it('returns true for monitoring device type', () => {
    expect(isInfraDeviceType('core-generic-monitoring')).toBe(true);
  });

  it('returns false for sensor device type', () => {
    expect(isInfraDeviceType('core-generic-sensor')).toBe(false);
  });

  it('returns false for gateway device type', () => {
    expect(isInfraDeviceType('core-generic-gateway')).toBe(false);
  });

  it('returns false for unknown/null/undefined device type', () => {
    expect(isInfraDeviceType('totally-unknown-id')).toBe(false);
    expect(isInfraDeviceType(null)).toBe(false);
    expect(isInfraDeviceType(undefined)).toBe(false);
    expect(isInfraDeviceType('')).toBe(false);
  });
});

describe('isSensorlikeDeviceType', () => {
  it('returns true for sensor device type', () => {
    expect(isSensorlikeDeviceType('core-generic-sensor')).toBe(true);
  });

  it('returns false for gateway device type', () => {
    expect(isSensorlikeDeviceType('core-generic-gateway')).toBe(false);
  });

  it('returns false for infra device types', () => {
    expect(isSensorlikeDeviceType('core-generic-broker')).toBe(false);
    expect(isSensorlikeDeviceType('core-generic-ingest')).toBe(false);
    expect(isSensorlikeDeviceType('core-generic-tsdb')).toBe(false);
    expect(isSensorlikeDeviceType('core-generic-monitoring')).toBe(false);
  });

  it('returns false for unknown device type', () => {
    expect(isSensorlikeDeviceType('totally-unknown-id')).toBe(false);
    expect(isSensorlikeDeviceType(null)).toBe(false);
    expect(isSensorlikeDeviceType(undefined)).toBe(false);
  });
});
