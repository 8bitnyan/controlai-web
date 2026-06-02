import { describe, expect, it } from 'vitest';
import { pctToPx, pxToPct } from '../coords';

describe('pctToPx', () => {
  it('converts 50% of 200px to 100px', () => {
    expect(pctToPx(50, 200)).toBe(100);
  });

  it('converts 0% to 0px', () => {
    expect(pctToPx(0, 500)).toBe(0);
  });

  it('converts 100% to full dimensionPx', () => {
    expect(pctToPx(100, 400)).toBe(400);
  });

  it('clamps pct below 0 to 0', () => {
    expect(pctToPx(-10, 200)).toBe(0);
  });

  it('clamps pct above 100 to dimensionPx', () => {
    expect(pctToPx(110, 200)).toBe(200);
  });

  it('returns 0 when dimensionPx is 0', () => {
    expect(pctToPx(50, 0)).toBe(0);
  });

  it('returns 0 when dimensionPx is negative', () => {
    expect(pctToPx(50, -100)).toBe(0);
  });
});

describe('pxToPct', () => {
  it('converts 100px of 200px to 50%', () => {
    expect(pxToPct(100, 200)).toBe(50);
  });

  it('converts 0px to 0%', () => {
    expect(pxToPct(0, 500)).toBe(0);
  });

  it('converts full dimension to 100%', () => {
    expect(pxToPct(400, 400)).toBe(100);
  });

  it('clamps px below 0 to 0%', () => {
    expect(pxToPct(-10, 200)).toBe(0);
  });

  it('clamps px above dimension to 100%', () => {
    expect(pxToPct(300, 200)).toBe(100);
  });

  it('returns 0 when dimensionPx is 0', () => {
    expect(pxToPct(50, 0)).toBe(0);
  });

  it('returns 0 when dimensionPx is negative', () => {
    expect(pxToPct(50, -100)).toBe(0);
  });
});

describe('round-trip pct → px → pct', () => {
  it('is lossless for in-range values', () => {
    const pct = 37.5;
    const dimensionPx = 800;
    expect(pxToPct(pctToPx(pct, dimensionPx), dimensionPx)).toBeCloseTo(pct);
  });
});
