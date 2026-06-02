import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { MapIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type FloorPlanKind = 'PLAN' | 'SECTION' | 'ELEVATION' | 'OTHER';

export interface FloorPlanThumbnailProps {
  id: string;
  name: string;
  kind: FloorPlanKind;
  imageUrl: string | null;
  updatedAt: Date | string;
  placementCount: number;
  orgId: string;
  projectId: string;
  siteId: string;
}

function kindLabel(kind: FloorPlanKind): string {
  const labels: Record<FloorPlanKind, string> = {
    PLAN: 'Plan',
    SECTION: 'Section',
    ELEVATION: 'Elevation',
    OTHER: 'Other',
  };
  return labels[kind];
}

function relativeDate(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const abs = Math.abs(diffSec);
  if (abs < 60) return rtf.format(diffSec, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  return rtf.format(Math.round(diffSec / 86400), 'day');
}

export function FloorPlanThumbnail({
  id,
  name,
  kind,
  imageUrl,
  updatedAt,
  placementCount,
  orgId,
  projectId,
  siteId,
}: FloorPlanThumbnailProps) {
  const href = `/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/${id}`;

  return (
    <Link href={href} className="group block focus:outline-none">
      <Card className="overflow-hidden transition-colors hover:border-primary/50 group-focus-visible:ring-2 group-focus-visible:ring-ring">
        {/* Thumbnail */}
        <div className="relative aspect-video w-full bg-muted/30 flex items-center justify-center">
          {imageUrl ? (
            <Image
              src={imageUrl}
              alt={name}
              fill
              className="object-cover"
              sizes="(max-width: 768px) 100vw, 33vw"
            />
          ) : (
            <MapIcon className="h-10 w-10 text-muted-foreground/40" aria-hidden />
          )}
        </div>

        <CardHeader className="pb-2 pt-3 px-3">
          <div className="flex items-start justify-between gap-2">
            <CardTitle className="text-sm font-medium leading-snug line-clamp-2">
              {name}
            </CardTitle>
            <Badge variant="secondary" className="shrink-0 text-[10px] px-1.5 py-0">
              {kindLabel(kind)}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="px-3 pb-3 pt-0">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{placementCount} device{placementCount !== 1 ? 's' : ''}</span>
            <span>{relativeDate(updatedAt)}</span>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
