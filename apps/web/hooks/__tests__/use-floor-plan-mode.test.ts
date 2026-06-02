import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFloorPlanMode } from '../use-floor-plan-mode';

const FLOOR_PLAN_ID = 'fp_abc123';
const STORAGE_KEY = `floorplan-view-mode:${FLOOR_PLAN_ID}`;

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe('useFloorPlanMode', () => {
  it('defaults to "simple" before localStorage hydrates', () => {
    const { result } = renderHook(() => useFloorPlanMode(FLOOR_PLAN_ID));
    // Before the useEffect fires (initial render), mode is the default
    expect(result.current[0]).toBe('simple');
  });

  it('reads persisted mode from localStorage after mount', async () => {
    localStorage.setItem(STORAGE_KEY, 'detailed');
    const { result } = renderHook(() => useFloorPlanMode(FLOOR_PLAN_ID));
    // After effect runs
    await act(async () => {});
    expect(result.current[0]).toBe('detailed');
  });

  it('defaults to "simple" when localStorage has no entry', async () => {
    const { result } = renderHook(() => useFloorPlanMode(FLOOR_PLAN_ID));
    await act(async () => {});
    expect(result.current[0]).toBe('simple');
  });

  it('defaults to "simple" when localStorage has an invalid value', async () => {
    localStorage.setItem(STORAGE_KEY, 'invalid-mode');
    const { result } = renderHook(() => useFloorPlanMode(FLOOR_PLAN_ID));
    await act(async () => {});
    expect(result.current[0]).toBe('simple');
  });

  it('setMode updates state and persists to localStorage', async () => {
    const { result } = renderHook(() => useFloorPlanMode(FLOOR_PLAN_ID));
    await act(async () => {});
    act(() => {
      result.current[1]('detailed');
    });
    expect(result.current[0]).toBe('detailed');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('detailed');
  });

  it('persists across rerenders', async () => {
    const { result, rerender } = renderHook(() => useFloorPlanMode(FLOOR_PLAN_ID));
    await act(async () => {});
    act(() => {
      result.current[1]('detailed');
    });
    rerender();
    expect(result.current[0]).toBe('detailed');
  });

  it('does not throw when localStorage.getItem throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    const { result } = renderHook(() => useFloorPlanMode(FLOOR_PLAN_ID));
    await act(async () => {});
    expect(result.current[0]).toBe('simple');
    vi.restoreAllMocks();
  });

  it('does not throw when localStorage.setItem throws', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    const { result } = renderHook(() => useFloorPlanMode(FLOOR_PLAN_ID));
    await act(async () => {});
    expect(() => {
      act(() => {
        result.current[1]('detailed');
      });
    }).not.toThrow();
    vi.restoreAllMocks();
  });

  it('re-hydrates when floorPlanId changes', async () => {
    const OTHER_ID = 'fp_other';
    localStorage.setItem(`floorplan-view-mode:${OTHER_ID}`, 'detailed');

    const { result, rerender } = renderHook(
      ({ id }) => useFloorPlanMode(id),
      { initialProps: { id: FLOOR_PLAN_ID } },
    );
    await act(async () => {});
    expect(result.current[0]).toBe('simple');

    rerender({ id: OTHER_ID });
    await act(async () => {});
    expect(result.current[0]).toBe('detailed');
  });
});
