'use client';

/**
 * FloorPlanGeoMap
 *
 * Docked minimap (bottom-left overlay, absolute-positioned) that renders
 * placed floor plans as draggable pins. Dragging a pin updates its geo
 * coordinates via floorPlan.setLocation.
 *
 * When the parent site has no coordinate the component shows a readable
 * hint instead of a map.
 *
 * Must be rendered inside <NaverMapsProvider>.
 */

import React, { useMemo } from 'react';
import { MapPin } from 'lucide-react';
import { NaverMap, type MapMarker } from '@/components/maps/naver-map';
import { trpc } from '@/lib/trpc/client';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export interface FloorPlanGeoItem {
  id: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
}

interface FloorPlanGeoMapProps {
  orgId: string;
  siteId: string;
  /** Coordinate of the parent site; null means "site not placed yet". */
  siteCoordinate: { lat: number; lng: number } | null;
  floorPlans: FloorPlanGeoItem[];
  /** The floor plan whose pin should be centred/highlighted. */
  focusedFloorPlanId: string | null;
  /** Optional callback to open the site-location dialog from the empty state. */
  onSetSiteLocation?: () => void;
  className?: string;
}

/** HTML content for a floor-plan pin. */
function buildFloorPlanMarkerContent(name: string, focused: boolean): string {
  const bg = focused ? '#f97316' : '#3b82f6';
  const label = name.length > 14 ? name.slice(0, 13) + '…' : name;
  return `
    <div style="
      display:flex;flex-direction:column;align-items:center;
      cursor:grab;user-select:none;
    ">
      <div style="
        background:${bg};color:#fff;border-radius:6px;padding:3px 7px;
        font-size:11px;font-weight:600;white-space:nowrap;
        box-shadow:0 2px 6px rgba(0,0,0,0.3);border:2px solid #fff;
      ">${label}</div>
      <div style="
        width:0;height:0;
        border-left:5px solid transparent;
        border-right:5px solid transparent;
        border-top:7px solid ${bg};
      "></div>
    </div>
  `;
}

export function FloorPlanGeoMap({
  orgId,
  siteId,
  siteCoordinate,
  floorPlans,
  focusedFloorPlanId,
  onSetSiteLocation,
  className,
}: FloorPlanGeoMapProps) {
  const utils = trpc.useUtils();
  const setLocation = trpc.floorPlan.setLocation.useMutation({
    onSuccess: () => {
      utils.floorPlan.list.invalidate({ orgId, siteId });
    },
  });

  const placedFloorPlans = useMemo(
    () => floorPlans.filter((fp) => fp.latitude != null && fp.longitude != null),
    [floorPlans],
  );

  // Map center: focused pin if available, otherwise site coordinate.
  const center = useMemo<{ lat: number; lng: number }>(() => {
    if (focusedFloorPlanId) {
      const fp = placedFloorPlans.find((fp) => fp.id === focusedFloorPlanId);
      if (fp?.latitude != null && fp.longitude != null) {
        return { lat: fp.latitude, lng: fp.longitude };
      }
    }
    return siteCoordinate ?? { lat: 37.5665, lng: 126.978 };
  }, [focusedFloorPlanId, placedFloorPlans, siteCoordinate]);

  const markers: MapMarker[] = useMemo(
    () =>
      placedFloorPlans.map((fp) => ({
        id: fp.id,
        lat: fp.latitude!,
        lng: fp.longitude!,
        content: buildFloorPlanMarkerContent(fp.name, fp.id === focusedFloorPlanId),
        title: fp.name,
        draggable: true,
        onDragEnd: (lat, lng) => {
          setLocation.mutate({ orgId, floorPlanId: fp.id, latitude: lat, longitude: lng });
        },
      })),
    [placedFloorPlans, focusedFloorPlanId, orgId, setLocation],
  );

  const containerCls = cn(
    'absolute bottom-4 left-4 w-72 h-52 rounded-xl overflow-hidden shadow-lg border border-border z-10',
    className,
  );

  if (!siteCoordinate) {
    return (
      <div className={cn(containerCls, 'flex flex-col items-center justify-center gap-2 bg-muted/90 text-muted-foreground')}>
        <MapPin className="h-5 w-5 opacity-60" aria-hidden />
        <p className="text-xs text-center px-4 leading-relaxed">
          Set the site location first to place floor plans on the map.
        </p>
        {onSetSiteLocation && (
          <Button size="sm" variant="secondary" onClick={onSetSiteLocation}>
            <MapPin className="h-3.5 w-3.5 mr-1.5" aria-hidden />
            Set site location
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className={containerCls}>
      <NaverMap
        center={center}
        zoom={15}
        markers={markers}
        className="h-full w-full"
      />
    </div>
  );
}
