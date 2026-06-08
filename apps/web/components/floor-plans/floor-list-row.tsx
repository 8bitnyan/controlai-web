'use client';

/**
 * FloorListRow
 *
 * Nested child row rendered under an expanded BuildingListRow.
 * Shows a floor plan's thumbnail, name, and last-updated meta.
 * Hover actions: Replace Image + Delete.
 */

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Map } from 'lucide-react';
import { ReplaceFloorPlanImageButton } from '@/components/floor-plans/replace-floor-plan-image-button';
import { DeleteFloorPlanButton } from '@/components/floor-plans/delete-floor-plan-button';

export interface FloorData {
  id: string;
  name: string;
  kind: string;
  imageUrl: string | null;
  updatedAt: Date;
  level: number | null;
}

interface FloorListRowProps {
  floor: FloorData;
  orgId: string;
  projectId: string;
  siteId: string;
}

export function FloorListRow({ floor, orgId, projectId, siteId }: FloorListRowProps) {
  const editorHref = `/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/${floor.id}`;

  const updatedLabel = floor.updatedAt
    ? `Last updated ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(floor.updatedAt))}`
    : null;

  return (
    <div className="ml-10 pl-4 border-l-2 border-muted/50 group relative">
      <div className="flex items-center gap-3 p-2 rounded-lg hover:bg-muted/50 border border-transparent hover:border-border transition-colors relative">
        {/* Thumbnail */}
        <div className="w-16 h-10 rounded bg-muted/40 overflow-hidden flex-shrink-0 relative border border-border/50 flex items-center justify-center">
          {floor.imageUrl ? (
            <Image
              src={floor.imageUrl}
              alt={`${floor.name} image`}
              fill
              className="object-cover"
            />
          ) : (
            <Map className="h-4 w-4 text-muted-foreground/30" aria-hidden />
          )}
        </div>

        {/* Clickable meta block — navigates to floor editor */}
        <Link
          href={editorHref}
          className="flex-1 min-w-0 flex flex-col justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
        >
          <span className="text-sm font-semibold truncate text-foreground">{floor.name}</span>
          {updatedLabel && (
            <span className="text-xs text-muted-foreground mt-0.5">{updatedLabel}</span>
          )}
        </Link>

        {/* Hover actions */}
        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
          <ReplaceFloorPlanImageButton
            orgId={orgId}
            siteId={siteId}
            floorPlanId={floor.id}
            floorPlanName={floor.name}
          />
          <DeleteFloorPlanButton
            orgId={orgId}
            siteId={siteId}
            floorPlanId={floor.id}
            floorPlanName={floor.name}
          />
        </div>
      </div>
    </div>
  );
}
