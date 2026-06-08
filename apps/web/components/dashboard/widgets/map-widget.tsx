'use client';

import type { WidgetConfig } from '@controlai-web/shared-types';
import { trpc } from '@/lib/trpc/client';
import { useLiveTelemetryAggregate } from '@/stores/live-telemetry-store';
import { LeafletMapProvider } from './map/leaflet-provider';
import type { MapMarker } from './map/types';
import type { WidgetComponentProps } from '@/components/dashboard/widget-types';

// MapWidgetConfig is the narrowed variant of WidgetConfig where type === 'map'.
type MapWidgetConfig = Extract<WidgetConfig, { type: 'map' }>;

/**
 * Dashboard map widget.
 *
 * Markers are derived from Building records (which carry lat/lng) belonging
 * to the current site. Per-site device online/offline status is aggregated
 * from the live telemetry store.
 *
 * Gap: Device→Building associations do not exist in the current schema, so all
 * building markers share the site-wide aggregate freshness status. Per-building
 * breakdown can be added once the Device model gains a buildingId field.
 */
export function MapWidget({ config, orgId, siteId }: WidgetComponentProps<MapWidgetConfig>) {
  const { data: buildings, isLoading } = trpc.building.list.useQuery({ orgId, siteId });

  // Aggregate freshness across all devices reported to the live store.
  const { anyFresh } = useLiveTelemetryAggregate();

  // Site-wide status used for all building markers (see gap note above).
  const siteStatus: MapMarker['status'] = anyFresh ? 'online' : 'offline';

  // Build markers only from buildings that carry valid coordinates.
  const markers: MapMarker[] = (buildings ?? [])
    .filter(
      (b): b is typeof b & { latitude: number; longitude: number } =>
        b.latitude != null && b.longitude != null,
    )
    .map((b) => ({
      id: b.id,
      lat: b.latitude,
      lng: b.longitude,
      label: b.name,
      status: siteStatus,
      kind: 'building' as const,
    }));

  if (isLoading) {
    return <div className="h-full w-full animate-pulse rounded bg-muted" />;
  }

  if (markers.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
        <p className="text-sm text-muted-foreground">No locations to display.</p>
        <p className="text-xs text-muted-foreground">
          Add coordinates to buildings in the site settings to see them here.
        </p>
      </div>
    );
  }

  // If the config still carries the default center (0, 0), auto-center on the
  // first marker so the map is immediately useful without manual configuration.
  // markers.length > 0 is guaranteed by the empty-state guard above.
  const firstMarker = markers[0] as MapMarker;
  const center =
    config.center.lat !== 0 || config.center.lng !== 0
      ? config.center
      : { lat: firstMarker.lat, lng: firstMarker.lng };

  return (
    <div className="h-full w-full overflow-hidden rounded">
      <LeafletMapProvider center={center} zoom={config.zoom} markers={markers} />
    </div>
  );
}

export default MapWidget;
