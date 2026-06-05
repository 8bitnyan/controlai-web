'use client';

/**
 * FloorPlanGeoMap
 *
 * Docked minimap (bottom-left overlay, absolute-positioned) that renders
 * placed floor plans and buildings as draggable pins.
 *
 * - Standalone floor-plan pins: blue — drag updates lat/lng via floorPlan.setLocation.
 * - Building pins: green — drag updates lat/lng via building.setLocation; click navigates
 *   to the building detail page.
 *
 * When the parent site has no coordinate the component shows a readable
 * hint instead of a map.
 *
 * Must be rendered inside <NaverMapsProvider>.
 */

import React, { useMemo } from 'react';
import { useRouter } from 'next/navigation';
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

export interface BuildingGeoItem {
  id: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
}

interface FloorPlanGeoMapProps {
  orgId: string;
  siteId: string;
  projectId?: string;
  /** Coordinate of the parent site; null means "site not placed yet". */
  siteCoordinate: { lat: number; lng: number } | null;
  /** Standalone floor plans (no buildingId). */
  floorPlans: FloorPlanGeoItem[];
  /** Buildings with geo pins. */
  buildings?: BuildingGeoItem[];
  /** The floor plan whose pin should be centred/highlighted. */
  focusedFloorPlanId: string | null;
  /** Optional callback to open the site-location dialog from the empty state. */
  onSetSiteLocation?: () => void;
  className?: string;
}

/** HTML content for a floor-plan pin (blue). */
function buildFloorPlanMarkerContent(name: string, focused: boolean): string {
  const bg = focused ? '#f97316' : '#3b82f6';
  const label = name.length > 14 ? name.slice(0, 13) + '…' : name;
  return `
    <div style="display:flex;flex-direction:column;align-items:center;cursor:grab;user-select:none;">
      <div style="background:${bg};color:#fff;border-radius:6px;padding:3px 7px;font-size:11px;font-weight:600;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.3);border:2px solid #fff;">${label}</div>
      <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:7px solid ${bg};"></div>
    </div>
  `;
}

/** HTML content for a building pin (green). */
function buildBuildingMarkerContent(name: string): string {
  const bg = '#16a34a';
  const label = name.length > 14 ? name.slice(0, 13) + '…' : name;
  return `
    <div style="display:flex;flex-direction:column;align-items:center;cursor:grab;user-select:none;">
      <div style="background:${bg};color:#fff;border-radius:6px;padding:3px 7px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);border:2px solid #fff;">🏢 ${label}</div>
      <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:7px solid ${bg};"></div>
    </div>
  `;
}

export function FloorPlanGeoMap({
  orgId,
  siteId,
  projectId,
  siteCoordinate,
  floorPlans,
  buildings = [],
  focusedFloorPlanId,
  onSetSiteLocation,
  className,
}: FloorPlanGeoMapProps) {
  const router = useRouter();
  const utils = trpc.useUtils();

  const setFloorPlanLocation = trpc.floorPlan.setLocation.useMutation({
    onSuccess: () => {
      utils.floorPlan.list.invalidate({ orgId, siteId });
    },
  });

  const setBuildingLocation = trpc.building.setLocation.useMutation({
    onSuccess: () => {
      utils.building.list.invalidate({ orgId, siteId });
    },
  });

  const placedFloorPlans = useMemo(
    () => floorPlans.filter((fp) => fp.latitude != null && fp.longitude != null),
    [floorPlans],
  );

  const placedBuildings = useMemo(
    () => buildings.filter((b) => b.latitude != null && b.longitude != null),
    [buildings],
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

  const floorPlanMarkers: MapMarker[] = useMemo(
    () =>
      placedFloorPlans.map((fp) => ({
        id: fp.id,
        lat: fp.latitude!,
        lng: fp.longitude!,
        content: buildFloorPlanMarkerContent(fp.name, fp.id === focusedFloorPlanId),
        title: fp.name,
        draggable: true,
        onDragEnd: (lat, lng) => {
          setFloorPlanLocation.mutate({ orgId, floorPlanId: fp.id, latitude: lat, longitude: lng });
        },
      })),
    [placedFloorPlans, focusedFloorPlanId, orgId, setFloorPlanLocation],
  );

  const buildingMarkers: MapMarker[] = useMemo(
    () =>
      placedBuildings.map((b) => ({
        id: `building-${b.id}`,
        lat: b.latitude!,
        lng: b.longitude!,
        content: buildBuildingMarkerContent(b.name),
        title: b.name,
        draggable: true,
        onClick: () => {
          router.push(
            `/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/buildings/${b.id}`,
          );
        },
        onDragEnd: (lat, lng) => {
          setBuildingLocation.mutate({ orgId, buildingId: b.id, latitude: lat, longitude: lng });
        },
      })),
    [placedBuildings, orgId, projectId, siteId, router, setBuildingLocation],
  );

  const markers = [...floorPlanMarkers, ...buildingMarkers];

  const containerCls = cn(
    'absolute bottom-4 left-4 w-72 h-52 rounded-xl overflow-hidden shadow-lg border border-border z-10',
    className,
  );

  if (!siteCoordinate) {
    return (
      <div className={cn(containerCls, 'flex flex-col items-center justify-center gap-2 bg-muted/90 text-muted-foreground')}>
        <MapPin className="h-5 w-5 opacity-60" aria-hidden />
        <p className="text-xs text-center px-4 leading-relaxed">
          Set the site location first to place plans on the map.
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
