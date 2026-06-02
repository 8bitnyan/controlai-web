function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function pctToPx(pct: number, dimensionPx: number): number {
  if (dimensionPx <= 0) return 0;
  return (clamp(pct, 0, 100) / 100) * dimensionPx;
}

export function pxToPct(px: number, dimensionPx: number): number {
  if (dimensionPx <= 0) return 0;
  return clamp((px / dimensionPx) * 100, 0, 100);
}
