'use client';

import { useEffect, useState } from 'react';
import {
  FLOOR_PLAN_VIEW_MODE_DEFAULT,
  FLOOR_PLAN_VIEW_MODES,
  FloorPlanViewMode,
} from '@controlai-web/shared-types';

function storageKey(floorPlanId: string): string {
  return `floorplan-view-mode:${floorPlanId}`;
}

function readFromStorage(floorPlanId: string): FloorPlanViewMode {
  try {
    const raw = window.localStorage.getItem(storageKey(floorPlanId));
    if (raw && (FLOOR_PLAN_VIEW_MODES as readonly string[]).includes(raw)) {
      return raw as FloorPlanViewMode;
    }
  } catch {
    // localStorage unavailable (e.g. private-browsing quota exceeded)
  }
  return FLOOR_PLAN_VIEW_MODE_DEFAULT;
}

export function useFloorPlanMode(
  floorPlanId: string,
): [FloorPlanViewMode, (mode: FloorPlanViewMode) => void] {
  const [mode, setModeState] = useState<FloorPlanViewMode>(FLOOR_PLAN_VIEW_MODE_DEFAULT);

  // Hydrate from localStorage after mount (SSR-safe — no window access during render)
  useEffect(() => {
    setModeState(readFromStorage(floorPlanId));
  }, [floorPlanId]);

  const setMode = (next: FloorPlanViewMode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(storageKey(floorPlanId), next);
    } catch {
      // Silently swallow write errors (storage quota, etc.)
    }
  };

  return [mode, setMode];
}
