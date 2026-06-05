'use client';

import { createContext, useContext } from 'react';
import {
  useSiteTelemetry,
  type SiteTelemetryStatus,
} from '@/hooks/use-site-telemetry';

// ---------------------------------------------------------------------------
// Connection context — lets any descendant read the SSE connection status
// without prop-drilling.
// ---------------------------------------------------------------------------

const LiveTelemetryConnectionContext = createContext<SiteTelemetryStatus>('disconnected');

export function useLiveTelemetryConnection(): SiteTelemetryStatus {
  return useContext(LiveTelemetryConnectionContext);
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

interface LiveTelemetryProviderProps {
  orgId: string;
  siteId: string;
  children?: React.ReactNode;
}

/**
 * Mounts a single SSE subscription for the given org + site and feeds all
 * incoming telemetry into the shared live-telemetry store.
 *
 * Place this ONCE in the site-scoped layout so every descendant page shares
 * one EventSource connection instead of opening duplicate connections.
 */
export function LiveTelemetryProvider({ orgId, siteId, children }: LiveTelemetryProviderProps) {
  const { status } = useSiteTelemetry({ orgId, siteId });

  return (
    <LiveTelemetryConnectionContext.Provider value={status}>
      {children}
    </LiveTelemetryConnectionContext.Provider>
  );
}
