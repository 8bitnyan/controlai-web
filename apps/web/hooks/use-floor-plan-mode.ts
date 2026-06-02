'use client';

import { useState, useCallback, useEffect } from 'react';
import { floorPlanViewModeKey, type FloorPlanViewMode } from '@controlai-web/shared-types';

/**
 * Per-user, per-floor-plan view mode persisted in localStorage.
 *
 * Key: `floorplan-view-mode:<floorPlanId>`
 * Values: `"simple"` (default) | `"detailed"`
 *
 * Usage:
 *   const [mode, setMode] = useFloorPlanMode('fp-123');
 *   // mode is 'simple' | 'detailed'
 *   // setMode('detailed') persists immediately to localStorage
 */
export function useFloorPlanMode(
  floorPlanId: string,
): [FloorPlanViewMode, (next: FloorPlanViewMode) => void] {
  const key = floorPlanViewModeKey(floorPlanId);

  const [mode, setModeState] = useState<FloorPlanViewMode>(() => {
    // Avoid window access during SSR
    if (typeof window === 'undefined') return 'simple';
    const stored = window.localStorage.getItem(key);
    return stored === 'detailed' ? 'detailed' : 'simple';
  });

  // Sync to localStorage on hydration (in case initial state was SSR-default)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const stored = window.localStorage.getItem(key);
    const resolved: FloorPlanViewMode = stored === 'detailed' ? 'detailed' : 'simple';
    setModeState(resolved);
  }, [key]);

  const setMode = useCallback(
    (next: FloorPlanViewMode) => {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(key, next);
      }
      setModeState(next);
    },
    [key],
  );

  return [mode, setMode];
}
