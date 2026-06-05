'use client';

import React, { useState } from 'react';
import { MapIcon, PlusIcon } from 'lucide-react';
import { trpc } from '@/lib/trpc/client';
import { FloorPlanThumbnail } from '@/components/floor-plans/floor-plan-thumbnail';
import { ReplaceFloorPlanImageButton } from '@/components/floor-plans/replace-floor-plan-image-button';
import { FloorPlanUploader } from '@/components/floor-plans/floor-plan-uploader';
import { FloorPlanGeoMap } from '@/components/floor-plans/floor-plan-geo-map';
import { FloorPlanSidebar } from '@/components/floor-plans/floor-plan-sidebar';
import { FloorPlanPlacementDialog } from '@/components/floor-plans/floor-plan-placement-dialog';
import { NaverMapsProvider } from '@/components/providers/navermaps-provider';
import { SiteLocationDialog } from '@/components/sites/site-location-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface Props {
  params: Promise<{ orgId: string; projectId: string; siteId: string }>;
}

interface FloorPlanItem {
  id: string;
  name: string;
  kind: string;
  imageUrl: string | null;
  updatedAt: Date;
  latitude: number | null;
  longitude: number | null;
}

// Next 15: params is a Promise — unwrap with React.use() inside a client component.
export default function FloorPlansPage({ params }: Props) {
  const { orgId, projectId, siteId } = React.use(params);

  const utils = trpc.useUtils();

  const { data: floorPlans = [], isLoading } = trpc.floorPlan.list.useQuery({ orgId, siteId });

  // Fetch the site's coordinate using the existing site.list endpoint.
  // We filter client-side — project sites are small (typically < 20).
  const { data: sites = [] } = trpc.site.list.useQuery({ orgId, projectId });
  const currentSite = sites.find((s) => s.id === siteId);
  const siteCoordinate =
    currentSite?.latitude != null && currentSite.longitude != null
      ? { lat: currentSite.latitude, lng: currentSite.longitude }
      : null;

  const [dialogOpen, setDialogOpen] = useState(false);
  const [locationDialogOpen, setLocationDialogOpen] = useState(false);
  const [placementOpen, setPlacementOpen] = useState(false);
  const [focusedFloorPlanId, setFocusedFloorPlanId] = useState<string | null>(null);

  function handleUploadSuccess() {
    utils.floorPlan.list.invalidate({ orgId, siteId });
    setDialogOpen(false);
  }

  const typedFloorPlans = floorPlans as FloorPlanItem[];

  return (
    <NaverMapsProvider>
      {/* Full-height flex layout: scrollable main + fixed sidebar */}
      <div className="flex h-full overflow-hidden">
        {/* Main content area — scrollable, relative for minimap overlay */}
        <div className="flex-1 flex flex-col overflow-hidden relative">
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold">Floor Plans</h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Upload and manage floor plans for this site.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setPlacementOpen(true)}>
                  <MapIcon className="h-4 w-4 mr-1.5" />
                  Place on Map
                </Button>
                <Button size="sm" onClick={() => setDialogOpen(true)}>
                  <PlusIcon className="h-4 w-4 mr-1.5" />
                  Add Floor Plan
                </Button>
              </div>
            </div>

            {/* Upload dialog — single instance, controlled */}
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Add Floor Plan</DialogTitle>
                </DialogHeader>
                <FloorPlanUploader orgId={orgId} siteId={siteId} onSuccess={handleUploadSuccess} />
              </DialogContent>
            </Dialog>

            {/* Grid / loading / empty */}
            {isLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="aspect-video rounded-lg bg-muted/40 animate-pulse" />
                ))}
              </div>
            ) : typedFloorPlans.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 text-center gap-4">
                <div className="rounded-full bg-muted p-4">
                  <MapIcon className="h-8 w-8 text-muted-foreground" />
                </div>
                <div>
                  <p className="font-medium text-sm">No floor plans yet</p>
                  <p className="text-sm text-muted-foreground mt-1">
                    Add a floor plan to start placing devices.
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => setDialogOpen(true)}>
                  <PlusIcon className="h-4 w-4 mr-1.5" />
                  Add Floor Plan
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {typedFloorPlans.map((fp) => (
                  <div key={fp.id} className="relative group">
                    <FloorPlanThumbnail
                      id={fp.id}
                      name={fp.name}
                      kind={fp.kind as 'PLAN' | 'SECTION' | 'ELEVATION' | 'OTHER'}
                      imageUrl={fp.imageUrl ?? null}
                      updatedAt={fp.updatedAt}
                      placementCount={0}
                      orgId={orgId}
                      projectId={projectId}
                      siteId={siteId}
                    />
                    <div className="absolute top-2 right-2 z-10 opacity-0 group-hover:opacity-100 transition-opacity">
                      <ReplaceFloorPlanImageButton
                        orgId={orgId}
                        siteId={siteId}
                        floorPlanId={fp.id}
                        floorPlanName={fp.name}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Docked minimap — overlays the scrollable content (bottom-left) */}
          <FloorPlanGeoMap
            orgId={orgId}
            siteId={siteId}
            siteCoordinate={siteCoordinate}
            floorPlans={typedFloorPlans}
            focusedFloorPlanId={focusedFloorPlanId}
            onSetSiteLocation={() => setLocationDialogOpen(true)}
          />
        </div>

        {/* Geo-placement sidebar */}
        <FloorPlanSidebar
          orgId={orgId}
          siteId={siteId}
          siteCoordinate={siteCoordinate}
          floorPlans={typedFloorPlans}
          focusedFloorPlanId={focusedFloorPlanId}
          onFocus={setFocusedFloorPlanId}
          onSetSiteLocation={() => setLocationDialogOpen(true)}
        />
      </div>

      {/* Large placement dialog — opened from "Place on Map" button */}
      <FloorPlanPlacementDialog
        orgId={orgId}
        siteId={siteId}
        siteCoordinate={siteCoordinate}
        floorPlans={typedFloorPlans}
        open={placementOpen}
        onOpenChange={setPlacementOpen}
        onSetSiteLocation={() => setLocationDialogOpen(true)}
      />

      {/* Site-location dialog — opened from minimap or sidebar CTA */}
      <SiteLocationDialog
        orgId={orgId}
        siteId={siteId}
        initialLocation={{
          latitude: currentSite?.latitude ?? null,
          longitude: currentSite?.longitude ?? null,
          address: (currentSite as any)?.address ?? null,
        }}
        open={locationDialogOpen}
        onOpenChange={setLocationDialogOpen}
      />
    </NaverMapsProvider>
  );
}
