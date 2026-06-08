'use client';

/**
 * BuildingListRow
 *
 * Accordion row for a building in the vertical plans list.
 * - Chevron toggles expansion to reveal nested FloorListRow children.
 * - Row body click navigates to the building detail page.
 * - Hover actions: Place/Remove on site map, Delete.
 */

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Building2, ChevronRight, MapPin, MapPinOff, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { trpc } from '@/lib/trpc/client';
import { cn } from '@/lib/utils';
import { FloorListRow, type FloorData } from '@/components/floor-plans/floor-list-row';

export interface BuildingRowData {
  id: string;
  name: string;
  imageUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  floorPlans: FloorData[];
}

interface BuildingListRowProps {
  building: BuildingRowData;
  orgId: string;
  projectId: string;
  siteId: string;
  /** Coordinate of the parent site; null disables the Place action. */
  siteCoordinate: { lat: number; lng: number } | null;
  /** Called when this row is hovered — parent uses to focus the minimap pin. */
  onHoverFocus: (id: string | null) => void;
}

export function BuildingListRow({
  building,
  orgId,
  projectId,
  siteId,
  siteCoordinate,
  onHoverFocus,
}: BuildingListRowProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const utils = trpc.useUtils();

  const setBuildingLocation = trpc.building.setLocation.useMutation({
    onSuccess: () => {
      utils.building.list.invalidate({ orgId, siteId });
    },
    onError: (err) => {
      toast({ variant: 'destructive', title: 'Failed to update location', description: err.message });
    },
  });

  const deleteMutation = trpc.building.delete.useMutation({
    onSuccess: () => {
      utils.building.list.invalidate({ orgId, siteId });
      toast({ title: `Building "${building.name}" deleted.` });
    },
    onError: (err) => {
      toast({ variant: 'destructive', title: 'Delete failed', description: err.message });
    },
  });

  const isPlaced = building.latitude != null && building.longitude != null;
  const buildingDetailHref = `/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/buildings/${building.id}`;
  const floorCount = building.floorPlans.length;

  function handleToggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setIsExpanded((prev) => !prev);
  }

  function handlePlace(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!siteCoordinate) return;
    setBuildingLocation.mutate({
      orgId,
      buildingId: building.id,
      latitude: siteCoordinate.lat,
      longitude: siteCoordinate.lng,
    });
  }

  function handleRemove(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBuildingLocation.mutate({
      orgId,
      buildingId: building.id,
      latitude: null,
      longitude: null,
    });
  }

  function handleDelete(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (
      !window.confirm(
        `Delete building "${building.name}"? Its floor plans will also be affected. This cannot be undone.`,
      )
    )
      return;
    deleteMutation.mutate({ orgId, buildingId: building.id });
  }

  return (
    <div
      onMouseEnter={() => onHoverFocus(building.id)}
      onMouseLeave={() => onHoverFocus(null)}
    >
      {/* Accordion header row */}
      <div className="flex items-center gap-3 p-2 rounded-lg hover:bg-muted/50 border border-transparent hover:border-border transition-colors group relative">
        {/* Chevron toggle */}
        <button
          type="button"
          onClick={handleToggle}
          aria-label="Toggle floors"
          aria-expanded={isExpanded}
          className="shrink-0 p-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight
            className={cn(
              'h-4 w-4 text-muted-foreground transition-transform duration-200',
              isExpanded && 'rotate-90',
            )}
            aria-hidden
          />
        </button>

        {/* Thumbnail */}
        <div className="w-20 h-12 rounded bg-muted/40 overflow-hidden flex-shrink-0 relative border border-border/50 flex items-center justify-center">
          {building.imageUrl ? (
            <Image
              src={building.imageUrl}
              alt={`${building.name} image`}
              fill
              className="object-cover"
            />
          ) : (
            <Building2 className="h-5 w-5 text-muted-foreground/30" aria-hidden />
          )}
        </div>

        {/* Meta block — navigates to building detail */}
        <Link
          href={buildingDetailHref}
          className="flex-1 min-w-0 flex flex-col justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-semibold truncate text-foreground">{building.name}</span>
            {isPlaced && (
              <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-5 shrink-0">
                📍 Placed
              </Badge>
            )}
          </div>
          <span className="text-xs text-muted-foreground mt-0.5">
            {floorCount === 1 ? '1 floor' : `${floorCount} floors`}
          </span>
        </Link>

        {/* Hover actions */}
        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
          {isPlaced ? (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label={`Remove ${building.name} from map`}
              title="Remove from map"
              disabled={setBuildingLocation.isPending}
              onClick={handleRemove}
            >
              <MapPinOff className="h-4 w-4 text-muted-foreground" aria-hidden />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label={`Place ${building.name} on map`}
              title={siteCoordinate ? 'Place on map' : 'Set site location first'}
              disabled={!siteCoordinate || setBuildingLocation.isPending}
              onClick={handlePlace}
            >
              <MapPin className="h-4 w-4 text-muted-foreground" aria-hidden />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-destructive hover:text-destructive"
            aria-label={`Delete ${building.name}`}
            disabled={deleteMutation.isPending}
            onClick={handleDelete}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>

      {/* Nested floor rows */}
      {isExpanded && floorCount > 0 && (
        <div className="mt-1 space-y-0.5">
          {building.floorPlans.map((floor) => (
            <FloorListRow
              key={floor.id}
              floor={floor}
              orgId={orgId}
              projectId={projectId}
              siteId={siteId}
            />
          ))}
        </div>
      )}
    </div>
  );
}
