'use client';

import { createContext, useContext } from 'react';

interface CanvasContextValue {
  orgId: string;
  siteGroupId: string;
  /**
   * The project that owns this canvas's Site (siteGroupId). Used by provisioning
   * calls (`provisioning.broker.*`) which require a `projectId`, not a `siteGroupId`.
   *
   * IMPORTANT: This value MUST be explicitly provided by the parent
   * `CanvasContextProvider` — it is not derived automatically. If the provider
   * renders without a `projectId` the provisioning panel will be suppressed
   * (see `broker-node.tsx` guard: `{projectId && <BrokerProvisioningPanel … />}`).
   */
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
