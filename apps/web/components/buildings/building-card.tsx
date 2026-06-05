'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Building2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export interface BuildingCardProps {
  id: string;
  name: string;
  imageUrl: string | null;
  floorCount: number;
  latitude: number | null;
  longitude: number | null;
  orgId: string;
  projectId: string;
  siteId: string;
}

export function BuildingCard({
  id,
  name,
  imageUrl,
  floorCount,
  latitude,
  longitude,
  orgId,
  projectId,
  siteId,
}: BuildingCardProps) {
  const href = `/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/buildings/${id}`;

  return (
    <Link href={href} className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl">
      <Card className="overflow-hidden transition-all duration-200 group-hover:shadow-md group-hover:border-primary/30 group-focus-visible:ring-2 group-focus-visible:ring-ring h-full">
        {/* Thumbnail */}
        <div className="aspect-video relative bg-muted/40 overflow-hidden">
          {imageUrl ? (
            <Image
              src={imageUrl}
              alt={`${name} building image`}
              fill
              className="object-cover transition-transform duration-300 group-hover:scale-105"
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            />
          ) : (
            <div className="flex h-full items-center justify-center">
              <Building2 className="h-10 w-10 text-muted-foreground/30" aria-hidden />
            </div>
          )}
          {/* Placed badge */}
          {latitude != null && longitude != null && (
            <div className="absolute top-2 left-2">
              <Badge variant="secondary" className="text-xs py-0 px-1.5 bg-background/80 backdrop-blur-sm border border-border/50">
                📍 Placed
              </Badge>
            </div>
          )}
        </div>

        <CardHeader className="p-3 pb-0">
          <CardTitle className="text-sm font-semibold truncate" title={name}>
            {name}
          </CardTitle>
        </CardHeader>

        <CardContent className="p-3 pt-1">
          <p className="text-xs text-muted-foreground">
            {floorCount === 0
              ? 'No floors yet'
              : `${floorCount} floor${floorCount !== 1 ? 's' : ''}`}
          </p>
        </CardContent>
      </Card>
    </Link>
  );
}
