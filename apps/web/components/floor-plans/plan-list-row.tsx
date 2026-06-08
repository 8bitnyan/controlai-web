'use client';

/**
 * PlanListRow
 *
 * Standalone plan row in the vertical plans list.
 * No accordion — just a single row with thumbnail, name, meta, and hover actions.
 * Hover actions: Place/Remove on site map, Replace Image, Delete.
 */

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Map, MapPin, MapPinOff, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { trpc } from '@/lib/trpc/client';
import { ReplaceFloorPlanImageButton } from '@/components/floor-plans/replace-floor-plan-image-button';

export interface StandalonePlanData {
  id: string;
  name: string;
  kind: string;
  imageUrl: string | null;
  updatedAt: Date;
  latitude: number | null;
  longitude: number | null;
}

interface PlanListRowProps {
  plan: StandalonePlanData;
  orgId: string;
  projectId: string;
  siteId: string;
  /** Coordinate of the parent site; null disables the Place action. */
  siteCoordinate: { lat: number; lng: number } | null;
  /** Called when this row is hovered — parent uses to focus the minimap pin. */
  onHoverFocus: (id: string | null) => void;
}

export function PlanListRow({
  plan,
  orgId,
  projectId,
  siteId,
  siteCoordinate,
  onHoverFocus,
}: PlanListRowProps) {
  const utils = trpc.useUtils();

  const setFloorPlanLocation = trpc.floorPlan.setLocation.useMutation({
    onSuccess: () => {
      utils.floorPlan.list.invalidate({ orgId, siteId });
    },
    onError: (err) => {
      toast({ variant: 'destructive', title: 'Failed to update location', description: err.message });
    },
  });

  const deleteMutation = trpc.floorPlan.delete.useMutation({
    onSuccess: () => {
      utils.floorPlan.list.invalidate({ orgId, siteId });
      toast({ title: `"${plan.name}" deleted.` });
    },
    onError: (err) => {
      toast({ variant: 'destructive', title: 'Delete failed', description: err.message });
    },
  });

  const isPlaced = plan.latitude != null && plan.longitude != null;
  const editorHref = `/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/${plan.id}`;

  const updatedLabel = plan.updatedAt
    ? `Last updated ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(plan.updatedAt))}`
    : null;

  function handlePlace(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!siteCoordinate) return;
    setFloorPlanLocation.mutate({
      orgId,
      floorPlanId: plan.id,
      latitude: siteCoordinate.lat,
      longitude: siteCoordinate.lng,
    });
  }

  function handleRemove(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setFloorPlanLocation.mutate({
      orgId,
      floorPlanId: plan.id,
      latitude: null,
      longitude: null,
    });
  }

  function handleDelete(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!window.confirm(`Delete "${plan.name}"? This cannot be undone.`)) return;
    deleteMutation.mutate({ orgId, floorPlanId: plan.id });
  }

  return (
    <div
      onMouseEnter={() => onHoverFocus(plan.id)}
      onMouseLeave={() => onHoverFocus(null)}
      className="flex items-center gap-3 p-2 rounded-lg hover:bg-muted/50 border border-transparent hover:border-border transition-colors group relative"
    >
      {/* Thumbnail */}
      <div className="w-20 h-12 rounded bg-muted/40 overflow-hidden flex-shrink-0 relative border border-border/50 flex items-center justify-center">
        {plan.imageUrl ? (
          <Image
            src={plan.imageUrl}
            alt={`${plan.name} image`}
            fill
            className="object-cover"
          />
        ) : (
          <Map className="h-5 w-5 text-muted-foreground/30" aria-hidden />
        )}
      </div>

      {/* Meta block — navigates to floor editor */}
      <Link
        href={editorHref}
        className="flex-1 min-w-0 flex flex-col justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-sm font-semibold truncate text-foreground">{plan.name}</span>
          {isPlaced && (
            <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-5 shrink-0">
              📍 Placed
            </Badge>
          )}
        </div>
        {updatedLabel && (
          <span className="text-xs text-muted-foreground mt-0.5">{updatedLabel}</span>
        )}
      </Link>

      {/* Hover actions */}
      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
        {isPlaced ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            aria-label={`Remove ${plan.name} from map`}
            title="Remove from map"
            disabled={setFloorPlanLocation.isPending}
            onClick={handleRemove}
          >
            <MapPinOff className="h-4 w-4 text-muted-foreground" aria-hidden />
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            aria-label={`Place ${plan.name} on map`}
            title={siteCoordinate ? 'Place on map' : 'Set site location first'}
            disabled={!siteCoordinate || setFloorPlanLocation.isPending}
            onClick={handlePlace}
          >
            <MapPin className="h-4 w-4 text-muted-foreground" aria-hidden />
          </Button>
        )}
        <ReplaceFloorPlanImageButton
          orgId={orgId}
          siteId={siteId}
          floorPlanId={plan.id}
          floorPlanName={plan.name}
        />
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-destructive hover:text-destructive"
          aria-label={`Delete ${plan.name}`}
          disabled={deleteMutation.isPending}
          onClick={handleDelete}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
