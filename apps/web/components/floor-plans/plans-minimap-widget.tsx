'use client';

/**
 * PlansMinimapWidget
 *
 * Sticky right-column widget that replaces both the docked FloorPlanGeoMap
 * overlay and the FloorPlanSidebar. Shows a summary count ("N placed · N
 * unplaced") plus the geo map embedded at full widget width.
 *
 * When the site has no coordinate the map area renders a CTA to set it.
 */

import React from 'react';
import { MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FloorPlanGeoMap, type FloorPlanGeoItem, type BuildingGeoItem } from '@/components/floor-plans/floor-plan-geo-map';

interface PlansMinimapWidgetProps {
  orgId: string;
  projectId: string;
  siteId: string;
  floorPlans: FloorPlanGeoItem[];
  buildings: BuildingGeoItem[];
  focusedFloorPlanId: string | null;
  siteCoordinate: { lat: number; lng: number } | null;
  onSetSiteLocation: () => void;
}

export function PlansMinimapWidget({
  orgId,
  projectId,
  siteId,
  floorPlans,
  buildings,
  focusedFloorPlanId,
  siteCoordinate,
  onSetSiteLocation,
}: PlansMinimapWidgetProps) {
  const placedCount =
    floorPlans.filter((fp) => fp.latitude != null && fp.longitude != null).length +
    buildings.filter((b) => b.latitude != null && b.longitude != null).length;

  const unplacedCount =
    floorPlans.filter((fp) => fp.latitude == null || fp.longitude == null).length +
    buildings.filter((b) => b.latitude == null || b.longitude == null).length;

  return (
    <div className="rounded-xl border border-border bg-card flex flex-col overflow-hidden shadow-sm sticky top-6">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-border bg-muted/10">
        <span className="text-sm font-semibold">Map Placement</span>
        <span className="text-xs text-muted-foreground">
          {placedCount} placed · {unplacedCount} unplaced
        </span>
      </div>

      {/* Map area */}
      <div className="h-72 relative w-full bg-muted/20">
        {siteCoordinate ? (
          <FloorPlanGeoMap
            orgId={orgId}
            siteId={siteId}
            projectId={projectId}
            siteCoordinate={siteCoordinate}
            floorPlans={floorPlans}
            buildings={buildings}
            focusedFloorPlanId={focusedFloorPlanId}
            onSetSiteLocation={onSetSiteLocation}
            className="relative w-full h-full bottom-auto left-auto shadow-none z-0 rounded-none"
          />
        ) : (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground px-4 text-center">
            <MapPin className="h-6 w-6 opacity-40" aria-hidden />
            <p className="text-xs leading-relaxed">
              Set the site location first to place plans on the map.
            </p>
            <Button size="sm" variant="secondary" onClick={onSetSiteLocation}>
              <MapPin className="h-3.5 w-3.5 mr-1.5" aria-hidden />
              Set site location
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
