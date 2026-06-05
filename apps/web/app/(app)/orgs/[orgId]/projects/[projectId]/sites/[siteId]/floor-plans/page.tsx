'use client';

import React, { useState } from 'react';
import { MapIcon, MapPin } from 'lucide-react';
import { trpc } from '@/lib/trpc/client';
import { FloorPlanThumbnail } from '@/components/floor-plans/floor-plan-thumbnail';
import { ReplaceFloorPlanImageButton } from '@/components/floor-plans/replace-floor-plan-image-button';
import { FloorPlanGeoMap } from '@/components/floor-plans/floor-plan-geo-map';
import { FloorPlanSidebar } from '@/components/floor-plans/floor-plan-sidebar';
import { FloorPlanPlacementDialog } from '@/components/floor-plans/floor-plan-placement-dialog';
import { NaverMapsProvider } from '@/components/providers/navermaps-provider';
import { SiteLocationDialog } from '@/components/sites/site-location-dialog';
import { BuildingCard } from '@/components/buildings/building-card';
import { AddPlanMenu } from '@/components/buildings/add-plan-menu';
import { Button } from '@/components/ui/button';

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
  buildingId: string | null;
  pinX: number | null;
  pinY: number | null;
  level: number | null;
}

interface BuildingItem {
  id: string;
  name: string;
  imageUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  floorPlans: { id: string }[];
}

// Next 15: params is a Promise — unwrap with React.use() inside a client component.
export default function FloorPlansPage({ params }: Props) {
  const { orgId, projectId, siteId } = React.use(params);

  const utils = trpc.useUtils();

  const { data: allFloorPlans = [], isLoading: fpLoading } = trpc.floorPlan.list.useQuery({ orgId, siteId });
  const { data: buildings = [], isLoading: buildingLoading } = trpc.building.list.useQuery({ orgId, siteId });

  // Fetch the site's coordinate using the existing site.list endpoint.
  const { data: sites = [] } = trpc.site.list.useQuery({ orgId, projectId });
  const currentSite = sites.find((s) => s.id === siteId);
  const siteCoordinate =
    currentSite?.latitude != null && currentSite.longitude != null
      ? { lat: currentSite.latitude, lng: currentSite.longitude }
      : null;

  const [locationDialogOpen, setLocationDialogOpen] = useState(false);
  const [focusedFloorPlanId, setFocusedFloorPlanId] = useState<string | null>(null);
  const [placementDialogOpen, setPlacementDialogOpen] = useState(false);

  function handleBuildingCreated() {
    utils.building.list.invalidate({ orgId, siteId });
  }

  function handlePlanCreated() {
    utils.floorPlan.list.invalidate({ orgId, siteId });
  }

  const typedFloorPlans = allFloorPlans as FloorPlanItem[];
  const typedBuildings = buildings as BuildingItem[];

  // Standalone plans: no buildingId
  const standalonePlans = typedFloorPlans.filter((fp) => !fp.buildingId);

  // For the geo map: standalone plan items + building items
  const standalonePlanGeoItems = standalonePlans.map((fp) => ({
    id: fp.id,
    name: fp.name,
    latitude: fp.latitude,
    longitude: fp.longitude,
  }));

  const buildingGeoItems = typedBuildings.map((b) => ({
    id: b.id,
    name: b.name,
    latitude: b.latitude,
    longitude: b.longitude,
  }));

  const isLoading = fpLoading || buildingLoading;
  const isEmpty = typedBuildings.length === 0 && standalonePlans.length === 0;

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
                <h2 className="text-lg font-semibold">Plans</h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Manage buildings and floor plans for this site.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPlacementDialogOpen(true)}
                  aria-label="Place plans and buildings on site map"
                >
                  <MapPin className="h-4 w-4 mr-1.5" aria-hidden />
                  Place on Map
                </Button>
                <AddPlanMenu
                  orgId={orgId}
                  siteId={siteId}
                  onBuildingCreated={handleBuildingCreated}
                  onPlanCreated={handlePlanCreated}
                />
              </div>
            </div>

            {/* Loading skeleton */}
            {isLoading ? (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="aspect-video rounded-lg bg-muted/40 animate-pulse" />
                  ))}
                </div>
              </div>
            ) : isEmpty ? (
              <div className="flex flex-col items-center justify-center py-24 text-center gap-4">
                <div className="rounded-full bg-muted p-4">
                  <MapIcon className="h-8 w-8 text-muted-foreground" />
                </div>
                <div>
                  <p className="font-medium text-sm">No plans yet</p>
                  <p className="text-sm text-muted-foreground mt-1">
                    Add a building or a standalone plan to get started.
                  </p>
                </div>
                <AddPlanMenu
                  orgId={orgId}
                  siteId={siteId}
                  onBuildingCreated={handleBuildingCreated}
                  onPlanCreated={handlePlanCreated}
                />
              </div>
            ) : (
              <div className="space-y-8">
                {/* Buildings section */}
                {typedBuildings.length > 0 && (
                  <section aria-label="Buildings">
                    <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                      Buildings
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {typedBuildings.map((building) => (
                        <BuildingCard
                          key={building.id}
                          id={building.id}
                          name={building.name}
                          imageUrl={building.imageUrl}
                          floorCount={building.floorPlans.length}
                          latitude={building.latitude}
                          longitude={building.longitude}
                          orgId={orgId}
                          projectId={projectId}
                          siteId={siteId}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Standalone Plans section */}
                {standalonePlans.length > 0 && (
                  <section aria-label="Standalone plans">
                    <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                      Plans
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {standalonePlans.map((fp) => (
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
                  </section>
                )}
              </div>
            )}
          </div>

          {/* Docked minimap — shows both building pins and standalone-plan pins */}
          <FloorPlanGeoMap
            orgId={orgId}
            siteId={siteId}
            projectId={projectId}
            siteCoordinate={siteCoordinate}
            floorPlans={standalonePlanGeoItems}
            buildings={buildingGeoItems}
            focusedFloorPlanId={focusedFloorPlanId}
            onSetSiteLocation={() => setLocationDialogOpen(true)}
          />
        </div>

        {/* Geo-placement sidebar — standalone plans + buildings */}
        <FloorPlanSidebar
          orgId={orgId}
          siteId={siteId}
          projectId={projectId}
          siteCoordinate={siteCoordinate}
          floorPlans={standalonePlanGeoItems}
          buildings={buildingGeoItems}
          focusedFloorPlanId={focusedFloorPlanId}
          onFocus={setFocusedFloorPlanId}
          onSetSiteLocation={() => setLocationDialogOpen(true)}
        />
      </div>

      {/* Full-screen placement dialog — shows both building and plan pins */}
      <FloorPlanPlacementDialog
        orgId={orgId}
        siteId={siteId}
        projectId={projectId}
        siteCoordinate={siteCoordinate}
        floorPlans={standalonePlanGeoItems}
        buildings={buildingGeoItems}
        open={placementDialogOpen}
        onOpenChange={setPlacementDialogOpen}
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
