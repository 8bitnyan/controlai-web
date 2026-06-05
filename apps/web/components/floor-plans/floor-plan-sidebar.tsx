'use client';

/**
 * FloorPlanSidebar
 *
 * Side panel listing buildings and standalone floor plans split into
 * "Placed" and "Unplaced" sections for each.
 *
 * - Buildings: clicking the placed row navigates to the building detail page.
 * - Standalone plans: clicking focuses the corresponding pin in the minimap.
 */

import React from 'react';
import { useRouter } from 'next/navigation';
import { MapPin, X, Plus, Building2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { trpc } from '@/lib/trpc/client';
import { cn } from '@/lib/utils';
import type { FloorPlanGeoItem, BuildingGeoItem } from './floor-plan-geo-map';

interface FloorPlanSidebarProps {
  orgId: string;
  siteId: string;
  projectId?: string;
  /** Parent site's coordinate; null = not placed yet (disables Place action). */
  siteCoordinate: { lat: number; lng: number } | null;
  /** Standalone floor plans (no buildingId). */
  floorPlans: FloorPlanGeoItem[];
  /** Buildings with geo pins. */
  buildings?: BuildingGeoItem[];
  focusedFloorPlanId: string | null;
  onFocus: (floorPlanId: string | null) => void;
  /** Optional callback to open the site-location dialog from the sidebar CTA. */
  onSetSiteLocation?: () => void;
  className?: string;
}

export function FloorPlanSidebar({
  orgId,
  siteId,
  projectId,
  siteCoordinate,
  floorPlans,
  buildings = [],
  focusedFloorPlanId,
  onFocus,
  onSetSiteLocation,
  className,
}: FloorPlanSidebarProps) {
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

  const placedFloorPlans = floorPlans.filter(
    (fp) => fp.latitude != null && fp.longitude != null,
  );
  const unplacedFloorPlans = floorPlans.filter(
    (fp) => fp.latitude == null || fp.longitude == null,
  );

  const placedBuildings = buildings.filter(
    (b) => b.latitude != null && b.longitude != null,
  );
  const unplacedBuildings = buildings.filter(
    (b) => b.latitude == null || b.longitude == null,
  );

  function handlePlaceFloorPlan(fp: FloorPlanGeoItem) {
    if (!siteCoordinate) return;
    setFloorPlanLocation.mutate({
      orgId,
      floorPlanId: fp.id,
      latitude: siteCoordinate.lat,
      longitude: siteCoordinate.lng,
    });
  }

  function handleRemoveFloorPlan(fp: FloorPlanGeoItem) {
    setFloorPlanLocation.mutate({
      orgId,
      floorPlanId: fp.id,
      latitude: null,
      longitude: null,
    });
    if (focusedFloorPlanId === fp.id) onFocus(null);
  }

  function handlePlaceBuilding(b: BuildingGeoItem) {
    if (!siteCoordinate) return;
    setBuildingLocation.mutate({
      orgId,
      buildingId: b.id,
      latitude: siteCoordinate.lat,
      longitude: siteCoordinate.lng,
    });
  }

  function handleRemoveBuilding(b: BuildingGeoItem) {
    setBuildingLocation.mutate({
      orgId,
      buildingId: b.id,
      latitude: null,
      longitude: null,
    });
  }

  const totalCount = floorPlans.length + buildings.length;

  return (
    <aside
      className={cn('w-64 border-l bg-background flex flex-col overflow-hidden', className)}
      aria-label="Plans geo-placement panel"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b">
        <h2 className="text-sm font-semibold">Map Placement</h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          {placedBuildings.length + placedFloorPlans.length} placed · {unplacedBuildings.length + unplacedFloorPlans.length} unplaced
        </p>
      </div>

      <div className="flex-1 overflow-y-auto divide-y">
        {/* Site-location CTA banner — shown when site has no coordinate */}
        {!siteCoordinate && onSetSiteLocation && (
          <div className="px-4 py-3 bg-muted/60 border-b flex flex-col gap-2">
            <p className="text-xs text-muted-foreground leading-snug">
              Set this site&apos;s location to start placing floor plans on the map.
            </p>
            <Button size="sm" onClick={onSetSiteLocation} className="w-full">
              <MapPin className="h-3.5 w-3.5 mr-1.5" aria-hidden />
              Set site location
            </Button>
          </div>
        )}

        {/* Buildings section */}
        {buildings.length > 0 && (
          <>
            <SectionHeader label="Buildings" />
            {/* Placed buildings */}
            {placedBuildings.length > 0 && (
              <>
                <SubSectionHeader label="Placed" />
                {placedBuildings.map((b) => (
                  <PlacedBuildingRow
                    key={b.id}
                    building={b}
                    onNavigate={() =>
                      router.push(
                        `/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/buildings/${b.id}`,
                      )
                    }
                    onRemove={() => handleRemoveBuilding(b)}
                    removing={setBuildingLocation.isPending && setBuildingLocation.variables?.buildingId === b.id}
                  />
                ))}
              </>
            )}
            {/* Unplaced buildings */}
            {unplacedBuildings.length > 0 && (
              <>
                <SubSectionHeader label="Unplaced" />
                {unplacedBuildings.map((b) => (
                  <UnplacedBuildingRow
                    key={b.id}
                    building={b}
                    canPlace={!!siteCoordinate}
                    onPlace={() => handlePlaceBuilding(b)}
                    placing={setBuildingLocation.isPending && setBuildingLocation.variables?.buildingId === b.id}
                    onNavigate={() =>
                      router.push(
                        `/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/buildings/${b.id}`,
                      )
                    }
                  />
                ))}
              </>
            )}
          </>
        )}

        {/* Standalone Plans section */}
        {floorPlans.length > 0 && (
          <>
            <SectionHeader label="Plans" />
            {/* Placed plans */}
            {placedFloorPlans.length > 0 && (
              <>
                <SubSectionHeader label="Placed" />
                {placedFloorPlans.map((fp) => (
                  <PlacedRow
                    key={fp.id}
                    floorPlan={fp}
                    focused={fp.id === focusedFloorPlanId}
                    onFocus={() => onFocus(fp.id === focusedFloorPlanId ? null : fp.id)}
                    onRemove={() => handleRemoveFloorPlan(fp)}
                    removing={setFloorPlanLocation.isPending && setFloorPlanLocation.variables?.floorPlanId === fp.id}
                  />
                ))}
              </>
            )}
            {/* Unplaced plans */}
            {unplacedFloorPlans.length > 0 && (
              <>
                <SubSectionHeader label="Unplaced" />
                {unplacedFloorPlans.map((fp) => (
                  <UnplacedRow
                    key={fp.id}
                    floorPlan={fp}
                    canPlace={!!siteCoordinate}
                    onPlace={() => handlePlaceFloorPlan(fp)}
                    placing={setFloorPlanLocation.isPending && setFloorPlanLocation.variables?.floorPlanId === fp.id}
                  />
                ))}
              </>
            )}
          </>
        )}

        {totalCount === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-center gap-2 text-muted-foreground px-4">
            <MapPin className="h-6 w-6 opacity-40" aria-hidden />
            <p className="text-xs">No plans yet. Add a building or plan to get started.</p>
          </div>
        )}
      </div>
    </aside>
  );
}

// ─── Section header components ────────────────────────────────────────────────

function SectionHeader({ label }: { label: string }) {
  return (
    <div className="px-4 py-2 bg-muted/60">
      <span className="text-xs font-semibold text-foreground/70 uppercase tracking-wider">
        {label}
      </span>
    </div>
  );
}

function SubSectionHeader({ label }: { label: string }) {
  return (
    <div className="px-4 py-1.5 bg-muted/30">
      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
        {label}
      </span>
    </div>
  );
}

// ─── Building row components ──────────────────────────────────────────────────

interface PlacedBuildingRowProps {
  building: BuildingGeoItem;
  onNavigate: () => void;
  onRemove: () => void;
  removing: boolean;
}

function PlacedBuildingRow({ building, onNavigate, onRemove, removing }: PlacedBuildingRowProps) {
  return (
    <div className="flex items-center gap-2 px-3 py-2.5 group transition-colors hover:bg-accent/60">
      <button
        type="button"
        onClick={onNavigate}
        className="flex items-center gap-2 flex-1 min-w-0 text-left"
        aria-label={`Open building ${building.name}`}
      >
        <Building2 className="h-4 w-4 shrink-0 text-green-600" aria-hidden />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium truncate">{building.name}</div>
          <div className="text-xs text-muted-foreground font-mono truncate">
            {building.latitude?.toFixed(4)}, {building.longitude?.toFixed(4)}
          </div>
        </div>
      </button>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={onRemove}
        disabled={removing}
        aria-label={`Remove ${building.name} from map`}
        title="Remove from map"
      >
        <X className="h-3 w-3" aria-hidden />
      </Button>
    </div>
  );
}

interface UnplacedBuildingRowProps {
  building: BuildingGeoItem;
  canPlace: boolean;
  onPlace: () => void;
  placing: boolean;
  onNavigate: () => void;
}

function UnplacedBuildingRow({ building, canPlace, onPlace, placing, onNavigate }: UnplacedBuildingRowProps) {
  return (
    <div className="flex items-center gap-2 px-3 py-2.5 hover:bg-accent/60 transition-colors group">
      <button
        type="button"
        onClick={onNavigate}
        className="flex items-center gap-2 flex-1 min-w-0 text-left"
        aria-label={`Open building ${building.name}`}
      >
        <Building2 className="h-4 w-4 shrink-0 text-muted-foreground/40" aria-hidden />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium truncate text-muted-foreground">{building.name}</div>
          <div className="text-xs text-muted-foreground/60">
            {canPlace ? 'No location set' : 'Set site location first'}
          </div>
        </div>
      </button>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={onPlace}
        disabled={!canPlace || placing}
        aria-label={`Place ${building.name} on map`}
        title={canPlace ? 'Place on map' : 'Set site location first'}
      >
        <Plus className="h-3 w-3" aria-hidden />
      </Button>
    </div>
  );
}

// ─── Floor plan row components ────────────────────────────────────────────────

interface PlacedRowProps {
  floorPlan: FloorPlanGeoItem;
  focused: boolean;
  onFocus: () => void;
  onRemove: () => void;
  removing: boolean;
}

function PlacedRow({ floorPlan, focused, onFocus, onRemove, removing }: PlacedRowProps) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 px-3 py-2.5 group transition-colors',
        focused ? 'bg-accent' : 'hover:bg-accent/60',
      )}
    >
      <button
        type="button"
        onClick={onFocus}
        className="flex items-center gap-2 flex-1 min-w-0 text-left"
        aria-label={`Focus ${floorPlan.name} on map`}
        aria-pressed={focused}
      >
        <MapPin
          className={cn('h-4 w-4 shrink-0', focused ? 'text-primary' : 'text-muted-foreground/60')}
          aria-hidden
        />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium truncate">{floorPlan.name}</div>
          <div className="text-xs text-muted-foreground font-mono truncate">
            {floorPlan.latitude?.toFixed(4)}, {floorPlan.longitude?.toFixed(4)}
          </div>
        </div>
      </button>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={onRemove}
        disabled={removing}
        aria-label={`Remove ${floorPlan.name} from map`}
        title="Remove from map"
      >
        <X className="h-3 w-3" aria-hidden />
      </Button>
    </div>
  );
}

interface UnplacedRowProps {
  floorPlan: FloorPlanGeoItem;
  canPlace: boolean;
  onPlace: () => void;
  placing: boolean;
}

function UnplacedRow({ floorPlan, canPlace, onPlace, placing }: UnplacedRowProps) {
  return (
    <div className="flex items-center gap-2 px-3 py-2.5 hover:bg-accent/60 transition-colors group">
      <MapPin className="h-4 w-4 shrink-0 text-muted-foreground/40" aria-hidden />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate text-muted-foreground">{floorPlan.name}</div>
        <div className="text-xs text-muted-foreground/60">
          {canPlace ? 'No location set' : 'Set site location first'}
        </div>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={onPlace}
        disabled={!canPlace || placing}
        aria-label={`Place ${floorPlan.name} on map`}
        title={canPlace ? 'Place on map' : 'Set site location first'}
      >
        <Plus className="h-3 w-3" aria-hidden />
      </Button>
    </div>
  );
}
