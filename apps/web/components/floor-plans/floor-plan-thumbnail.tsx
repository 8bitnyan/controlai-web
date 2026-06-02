'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { MapPin, Clock, Layers } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface FloorPlanSummary {
  id: string;
  name: string;
  kind: 'PLAN' | 'SECTION' | 'ELEVATION' | 'OTHER';
  imageUrl?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  updatedAt: string | Date;
  _count?: { placements: number };
}

interface FloorPlanThumbnailProps {
  floorPlan: FloorPlanSummary;
  href: string;
  className?: string;
}

const KIND_LABEL: Record<FloorPlanSummary['kind'], string> = {
  PLAN: '평면도',
  SECTION: '단면도',
  ELEVATION: '입면도',
  OTHER: '기타',
};

function formatRelativeDate(date: string | Date): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const diff = Date.now() - d.getTime();
  const minutes = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);
  if (days >= 1) return `${days}일 전`;
  if (hours >= 1) return `${hours}시간 전`;
  if (minutes >= 1) return `${minutes}분 전`;
  return '방금 전';
}

/**
 * Grid card for a single floor plan.
 * Links to the editor route and shows image thumbnail, kind badge,
 * placement count, and last-updated timestamp.
 */
export function FloorPlanThumbnail({ floorPlan, href, className }: FloorPlanThumbnailProps) {
  const placementCount = floorPlan._count?.placements ?? 0;

  return (
    <Link
      href={href}
      className={cn('group block focus-visible:outline-none', className)}
      aria-label={`Floor plan: ${floorPlan.name}`}
    >
      <Card className="overflow-hidden border transition-shadow group-hover:shadow-md group-focus-visible:ring-2 group-focus-visible:ring-ring">
        {/* Thumbnail image */}
        <div className="relative h-40 w-full bg-muted flex items-center justify-center overflow-hidden">
          {floorPlan.imageUrl ? (
            <Image
              src={floorPlan.imageUrl}
              alt={`${floorPlan.name} thumbnail`}
              fill
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
              className="object-cover transition-transform group-hover:scale-105"
              unoptimized={floorPlan.imageUrl.includes('localhost')}
            />
          ) : (
            <div className="flex flex-col items-center gap-1 text-muted-foreground">
              <MapPin className="h-8 w-8" aria-hidden />
              <span className="text-xs">이미지 없음</span>
            </div>
          )}

          {/* Kind badge overlay */}
          <div className="absolute top-2 right-2">
            <Badge variant="secondary" className="text-[10px] px-1.5 py-0.5">
              {KIND_LABEL[floorPlan.kind]}
            </Badge>
          </div>
        </div>

        {/* Card footer */}
        <div className="px-3 py-2.5 flex flex-col gap-1">
          <div className="font-medium text-sm text-foreground truncate">{floorPlan.name}</div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <Layers className="h-3 w-3" aria-hidden />
              {placementCount}개 장치
            </span>
            <span className="flex items-center gap-1">
              <Clock className="h-3 w-3" aria-hidden />
              {formatRelativeDate(floorPlan.updatedAt)}
            </span>
          </div>
        </div>
      </Card>
    </Link>
  );
}
