import { describe, expect, it } from 'vitest';
import { diffManifest } from '../device-type-diff';

const basePort = { id: 'p1', direction: 'out' as const, maxCount: 2, accepts: ['a'], provides: ['b'] };
const base = {
  category: 'sensor',
  ports: [basePort],
};

describe('diffManifest', () => {
  it('returns initial version on first save', () => {
    const result = diffManifest(null, base);
    expect(result.nextVersion).toBe('1.0');
    expect(result.isBreaking).toBe(false);
  });

  it('bumps minor for safe edit', () => {
    const result = diffManifest(base, { ...base, displayName: 'x' } as any, '1.2');
    expect(result.isBreaking).toBe(false);
    expect(result.nextVersion).toBe('1.3');
  });

  it('detects category change', () => {
    const result = diffManifest(base, { ...base, category: 'gateway' }, '1.2');
    expect(result.isBreaking).toBe(true);
    expect(result.issues.some((x) => x.kind === 'category_changed')).toBe(true);
    expect(result.nextVersion).toBe('2.0');
  });

  it('detects port_removed', () => {
    const result = diffManifest(base, { ...base, ports: [] }, '1.2');
    expect(result.issues.some((x) => x.kind === 'port_removed')).toBe(true);
  });

  it('detects direction_flipped', () => {
    const result = diffManifest(base, { ...base, ports: [{ ...basePort, direction: 'in' as const }] }, '1.2');
    expect(result.issues.some((x) => x.kind === 'direction_flipped')).toBe(true);
  });

  it('detects accepts_narrowed', () => {
    const oldM = { ...base, ports: [{ ...basePort, accepts: ['a', 'b'] }] };
    const newM = { ...base, ports: [{ ...basePort, accepts: ['a'] }] };
    const result = diffManifest(oldM, newM, '1.2');
    expect(result.issues.some((x) => x.kind === 'accepts_narrowed')).toBe(true);
  });

  it('detects provides_narrowed', () => {
    const oldM = { ...base, ports: [{ ...basePort, provides: ['a', 'b'] }] };
    const newM = { ...base, ports: [{ ...basePort, provides: ['a'] }] };
    const result = diffManifest(oldM, newM, '1.2');
    expect(result.issues.some((x) => x.kind === 'provides_narrowed')).toBe(true);
  });

  it('detects capacity_reduced', () => {
    const result = diffManifest(base, { ...base, ports: [{ ...basePort, maxCount: 1 }] }, '1.2');
    expect(result.issues.some((x) => x.kind === 'capacity_reduced')).toBe(true);
  });

  it('aggregates multiple breaking issues and major bumps', () => {
    const result = diffManifest(base, { ...base, category: 'gateway', ports: [] }, '1.2');
    expect(result.isBreaking).toBe(true);
    expect(result.issues.length).toBeGreaterThan(1);
    expect(result.nextVersion).toBe('2.0');
  });

  it('guards version overflow', () => {
    expect(diffManifest(base, { ...base, displayName: 'x' } as any, '99.99').nextVersion).toBe('99.100');
    expect(diffManifest(base, { ...base, category: 'gateway' }, '99.99').nextVersion).toBe('100.0');
  });
});
