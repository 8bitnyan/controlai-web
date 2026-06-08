'use client';

import { createContext, useContext } from 'react';

interface CanvasContextValue {
  orgId: string;
  siteGroupId: string;
  /** The project that owns this canvas's Site (siteGroupId). Available for provisioning calls. */
  projectId: string;
}

const CanvasContext = createContext<CanvasContextValue>({
  orgId: '',
  siteGroupId: '',
  projectId: '',
});

export function CanvasContextProvider({
  orgId,
  siteGroupId,
  projectId,
  children,
}: CanvasContextValue & { children: React.ReactNode }) {
  return (
    <CanvasContext.Provider value={{ orgId, siteGroupId, projectId }}>
      {children}
    </CanvasContext.Provider>
  );
}

export function useCanvasContext(): CanvasContextValue {
  return useContext(CanvasContext);
}
