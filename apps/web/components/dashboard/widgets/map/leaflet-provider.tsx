'use client';

import dynamic from 'next/dynamic';
import type { MapWidgetProps } from './types';

/**
 * Lazily loads the Leaflet map with SSR disabled.
 *
 * - `ssr: false` prevents the Leaflet window/document references from running
 *   during Next.js server rendering.
 * - Leaflet CSS is imported inside `leaflet-map-inner.tsx` so it is only ever
 *   evaluated client-side (inside the same dynamically-loaded module).
 */
const LeafletMapInner = dynamic(() => import('./leaflet-map-inner'), {
  ssr: false,
  loading: () => (
    <div className="h-full w-full animate-pulse rounded bg-muted" aria-label="Loading map…" />
  ),
});

/**
 * Default map provider for the dashboard map widget.
 * Drop-in replacement whenever a `MapProviderComponent` is required.
 */
export function LeafletMapProvider(props: MapWidgetProps) {
  return <LeafletMapInner {...props} />;
}
