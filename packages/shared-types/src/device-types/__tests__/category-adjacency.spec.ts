import { describe, expect, it } from 'vitest';
import { CATEGORY_ADJACENCY, isAdjacentCategory, type DeviceCategory } from '../category-adjacency';

describe('CATEGORY_ADJACENCY', () => {
  it('encodes the sensor→gateway→broker→ingest→tsdb→monitoring pipeline', () => {
    expect(CATEGORY_ADJACENCY.sensor).toEqual(['gateway']);
    expect(CATEGORY_ADJACENCY.gateway).toEqual(['broker']);
    expect(CATEGORY_ADJACENCY.broker).toEqual(['ingest']);
    expect(CATEGORY_ADJACENCY.ingest).toEqual(['tsdb']);
    expect(CATEGORY_ADJACENCY.tsdb).toEqual(['monitoring']);
    expect(CATEGORY_ADJACENCY.monitoring).toEqual([]);
  });

  it('isAdjacentCategory allows valid one-hop pairs', () => {
    expect(isAdjacentCategory('sensor', 'gateway')).toBe(true);
    expect(isAdjacentCategory('gateway', 'broker')).toBe(true);
    expect(isAdjacentCategory('broker', 'ingest')).toBe(true);
    expect(isAdjacentCategory('ingest', 'tsdb')).toBe(true);
    expect(isAdjacentCategory('tsdb', 'monitoring')).toBe(true);
  });

  it('isAdjacentCategory rejects cross-pipeline and reverse pairs', () => {
    expect(isAdjacentCategory('sensor', 'ingest')).toBe(false);
    expect(isAdjacentCategory('gateway', 'sensor')).toBe(false);
    expect(isAdjacentCategory('broker', 'sensor')).toBe(false);
    expect(isAdjacentCategory('monitoring', 'tsdb')).toBe(false);
    expect(isAdjacentCategory('sensor', 'sensor')).toBe(false);
  });

  it('every category has an adjacency entry', () => {
    const cats: DeviceCategory[] = ['sensor', 'gateway', 'broker', 'ingest', 'tsdb', 'monitoring'];
    for (const c of cats) expect(CATEGORY_ADJACENCY[c]).toBeDefined();
  });
});
