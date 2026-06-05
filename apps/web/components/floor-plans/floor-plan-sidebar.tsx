'use client';

/**
 * FloorPlanSidebar
 *
 * Side panel mirroring the project-map-view aside pattern.
 * Lists floor plans split into "Placed" and "Unplaced" sections.
 *
 * Placed rows:
 *   - Clicking focuses the corresponding pin in the minimap (selection callback).
 *   - "Remove" button clears the geo coordinate.
 *
 * Unplaced rows:
 *   - "Place" button drops the pin at the parent site's coordinate.
 *   - Disabled (with tooltip substitute) when the site has no coordinate.
 */

import React from 'react';
import { MapPin, X, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { trpc } from '@/lib/trpc/client';
import { cn } from '@/lib/utils';
import type { FloorPlanGeoItem } from './floor-plan-geo-map';

interface FloorPlanSidebarProps {
  orgId: string;
  siteId: string;
  /** Parent site's coordinate; null = not placed yet (disables Place action). */
  siteCoordinate: { lat: number; lng: number } | null;
  floorPlans: FloorPlanGeoItem[];
  focusedFloorPlanId: string | null;
  onFocus: (floorPlanId: string | null) => void;
  /** Optional callback to open the site-location dialog from the sidebar CTA. */
  onSetSiteLocation?: () => void;
  className?: string;
}

export function FloorPlanSidebar({
  orgId,
  siteId,
  siteCoordinate,
  floorPlans,
  focusedFloorPlanId,
  onFocus,
  onSetSiteLocation,
  className,
}: FloorPlanSidebarProps) {
  const utils = trpc.useUtils();
  const setLocation = trpc.floorPlan.setLocation.useMutation({
    onSuccess: () => {
      utils.floorPlan.list.invalidate({ orgId, siteId });
    },
  });

  const placedFloorPlans = floorPlans.filter(
    (fp) => fp.latitude != null && fp.longitude != null,
  );
  const unplacedFloorPlans = floorPlans.filter(
    (fp) => fp.latitude == null || fp.longitude == null,
  );

  function handlePlace(fp: FloorPlanGeoItem) {
    if (!siteCoordinate) return;
    setLocation.mutate({
      orgId,
      floorPlanId: fp.id,
      latitude: siteCoordinate.lat,
      longitude: siteCoordinate.lng,
    });
  }

  function handleRemove(fp: FloorPlanGeoItem) {
    setLocation.mutate({
      orgId,
      floorPlanId: fp.id,
      latitude: null,
      longitude: null,
    });
    if (focusedFloorPlanId === fp.id) onFocus(null);
  }

  return (
    <aside
      className={cn('w-64 border-l bg-background flex flex-col overflow-hidden', className)}
      aria-label="Floor plans geo-placement panel"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b">
        <h2 className="text-sm font-semibold">Floor Plans</h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          {placedFloorPlans.length} placed · {unplacedFloorPlans.length} unplaced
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

        {/* Placed section */}
        {placedFloorPlans.length > 0 && (
          <>
            <div className="px-4 py-2 bg-muted/40">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Placed
              </span>
            </div>
            {placedFloorPlans.map((fp) => (
              <PlacedRow
                key={fp.id}
                floorPlan={fp}
                focused={fp.id === focusedFloorPlanId}
                onFocus={() => onFocus(fp.id === focusedFloorPlanId ? null : fp.id)}
                onRemove={() => handleRemove(fp)}
                removing={setLocation.isPending && setLocation.variables?.floorPlanId === fp.id}
              />
            ))}
          </>
        )}

        {/* Unplaced section */}
        {unplacedFloorPlans.length > 0 && (
          <>
            <div className="px-4 py-2 bg-muted/40">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Unplaced
              </span>
            </div>
            {unplacedFloorPlans.map((fp) => (
              <UnplacedRow
                key={fp.id}
                floorPlan={fp}
                canPlace={!!siteCoordinate}
                onPlace={() => handlePlace(fp)}
                placing={setLocation.isPending && setLocation.variables?.floorPlanId === fp.id}
              />
            ))}
          </>
        )}

        {floorPlans.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-center gap-2 text-muted-foreground px-4">
            <MapPin className="h-6 w-6 opacity-40" aria-hidden />
            <p className="text-xs">No floor plans yet. Upload one to get started.</p>
          </div>
        )}
      </div>
    </aside>
  );
}

// ─── Row components ───────────────────────────────────────────────────────────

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
