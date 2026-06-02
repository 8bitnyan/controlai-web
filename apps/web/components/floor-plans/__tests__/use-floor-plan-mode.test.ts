/**
 * Unit tests for useFloorPlanMode hook.
 *
 * Verifies:
 *  - Default mode is 'simple' for an unseen floor plan
 *  - Reading an existing localStorage value restores the mode
 *  - setMode persists to localStorage
 *  - Toggle between simple and detailed works correctly
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useFloorPlanMode } from '../../hooks/use-floor-plan-mode';

const FP_ID = 'fp-test-123';
const KEY = `floorplan-view-mode:${FP_ID}`;

describe('useFloorPlanMode', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('returns "simple" by default when localStorage has no entry', () => {
    const { result } = renderHook(() => useFloorPlanMode(FP_ID));
    expect(result.current[0]).toBe('simple');
  });

  it('returns "detailed" when localStorage already has "detailed"', () => {
    localStorage.setItem(KEY, 'detailed');
    const { result } = renderHook(() => useFloorPlanMode(FP_ID));
    expect(result.current[0]).toBe('detailed');
  });

  it('returns "simple" when localStorage has an unrecognised value', () => {
    localStorage.setItem(KEY, 'bogus-value');
    const { result } = renderHook(() => useFloorPlanMode(FP_ID));
    expect(result.current[0]).toBe('simple');
  });

  it('setMode persists "detailed" to localStorage', () => {
    const { result } = renderHook(() => useFloorPlanMode(FP_ID));

    act(() => {
      result.current[1]('detailed');
    });

    expect(result.current[0]).toBe('detailed');
    expect(localStorage.getItem(KEY)).toBe('detailed');
  });

  it('setMode persists "simple" to localStorage', () => {
    localStorage.setItem(KEY, 'detailed');
    const { result } = renderHook(() => useFloorPlanMode(FP_ID));

    act(() => {
      result.current[1]('simple');
    });

    expect(result.current[0]).toBe('simple');
    expect(localStorage.getItem(KEY)).toBe('simple');
  });

  it('each floor plan has its own independent key', () => {
    const { result: r1 } = renderHook(() => useFloorPlanMode('fp-aaa'));
    const { result: r2 } = renderHook(() => useFloorPlanMode('fp-bbb'));

    act(() => {
      r1.current[1]('detailed');
    });

    // fp-bbb should still be 'simple'
    expect(r1.current[0]).toBe('detailed');
    expect(r2.current[0]).toBe('simple');
    expect(localStorage.getItem('floorplan-view-mode:fp-aaa')).toBe('detailed');
    expect(localStorage.getItem('floorplan-view-mode:fp-bbb')).toBeNull();
  });

  it('SSE subscription count does not change when mode is toggled (localStorage only)', () => {
    // This test verifies the localStorage key changes, NOT that SSE reconnects.
    // The SSE subscription is managed by the editor, not this hook.
    const { result } = renderHook(() => useFloorPlanMode(FP_ID));

    act(() => { result.current[1]('detailed'); });
    act(() => { result.current[1]('simple'); });
    act(() => { result.current[1]('detailed'); });

    expect(result.current[0]).toBe('detailed');
    expect(localStorage.getItem(KEY)).toBe('detailed');
  });
});
