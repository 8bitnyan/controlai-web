'use client';

import React, { useState } from 'react';
import { MapIcon, MapPin } from 'lucide-react';
import { trpc } from '@/lib/trpc/client';
import { FloorPlanPlacementDialog } from '@/components/floor-plans/floor-plan-placement-dialog';
import { NaverMapsProvider } from '@/components/providers/navermaps-provider';
import { SiteLocationDialog } from '@/components/sites/site-location-dialog';
import { AddPlanMenu } from '@/components/buildings/add-plan-menu';
import { Button } from '@/components/ui/button';
import { BuildingListRow, type BuildingRowData } from '@/components/floor-plans/building-list-row';
import { PlanListRow, type StandalonePlanData } from '@/components/floor-plans/plan-list-row';
import { PlansMinimapWidget } from '@/components/floor-plans/plans-minimap-widget';

interface Props {
  params: Promise<{ orgId: string; projectId: string; siteId: string }>;
}

// Full shape returned per floor plan from building.list / floorPlan.list.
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
  floorPlans: {
    id: string;
    name: string;
    kind: string;
    imageUrl: string | null;
    updatedAt: Date;
    level: number | null;
  }[];
}

// ─── Loading skeleton rows ─────────────────────────────────────────────────────

function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 p-2 rounded-lg animate-pulse">
      <div className="w-4 h-4 bg-muted/40 rounded shrink-0" />
      <div className="w-20 h-12 rounded bg-muted/40 shrink-0" />
      <div className="flex-1 flex flex-col gap-1.5">
        <div className="h-4 w-32 bg-muted/40 rounded" />
        <div className="h-3 w-24 bg-muted/40 rounded" />
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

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

  // Geo map items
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

  // Coerce buildings to BuildingRowData shape
  const buildingRows: BuildingRowData[] = typedBuildings.map((b) => ({
    id: b.id,
    name: b.name,
    imageUrl: b.imageUrl,
    latitude: b.latitude,
    longitude: b.longitude,
    floorPlans: b.floorPlans.map((fp) => ({
      id: fp.id,
      name: fp.name,
      kind: fp.kind,
      imageUrl: fp.imageUrl,
      updatedAt: fp.updatedAt,
      level: fp.level,
    })),
  }));

  // Coerce standalone plans to StandalonePlanData shape
  const standalonePlanRows: StandalonePlanData[] = standalonePlans.map((fp) => ({
    id: fp.id,
    name: fp.name,
    kind: fp.kind,
    imageUrl: fp.imageUrl,
    updatedAt: fp.updatedAt,
    latitude: fp.latitude,
    longitude: fp.longitude,
  }));

  const isLoading = fpLoading || buildingLoading;
  const isEmpty = typedBuildings.length === 0 && standalonePlans.length === 0;

  return (
    <NaverMapsProvider>
      <div className="flex flex-col h-full overflow-hidden">
        <div className="flex-1 overflow-y-auto p-6">
          {/* Two-column split */}
          <div className="flex flex-col lg:flex-row gap-6 items-start">
            {/* ── Left column: list ───────────────────────────────────────── */}
            <div className="flex-1 min-w-0 space-y-6">
              {/* Header */}
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div>
                  <h2 className="text-lg font-semibold">Plans</h2>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    Manage buildings and floor plans for this site.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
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
                <div className="space-y-1">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <SkeletonRow key={i} />
                  ))}
                </div>
              ) : isEmpty ? (
                /* Global empty state */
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
                  {buildingRows.length > 0 && (
                    <section aria-label="Buildings">
                      <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                        Buildings
                      </h3>
                      <div className="space-y-0.5">
                        {buildingRows.map((building) => (
                          <BuildingListRow
                            key={building.id}
                            building={building}
                            orgId={orgId}
                            projectId={projectId}
                            siteId={siteId}
                            siteCoordinate={siteCoordinate}
                            onHoverFocus={setFocusedFloorPlanId}
                          />
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Standalone plans section */}
                  {standalonePlanRows.length > 0 && (
                    <section aria-label="Standalone plans">
                      <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                        Plans
                      </h3>
                      <div className="space-y-0.5">
                        {standalonePlanRows.map((plan) => (
                          <PlanListRow
                            key={plan.id}
                            plan={plan}
                            orgId={orgId}
                            projectId={projectId}
                            siteId={siteId}
                            siteCoordinate={siteCoordinate}
                            onHoverFocus={setFocusedFloorPlanId}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>

            {/* ── Right column: minimap widget ─────────────────────────── */}
            <div className="w-full lg:w-96 shrink-0">
              <PlansMinimapWidget
                orgId={orgId}
                projectId={projectId}
                siteId={siteId}
                floorPlans={standalonePlanGeoItems}
                buildings={buildingGeoItems}
                focusedFloorPlanId={focusedFloorPlanId}
                siteCoordinate={siteCoordinate}
                onSetSiteLocation={() => setLocationDialogOpen(true)}
              />
            </div>
          </div>
        </div>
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

      {/* Site-location dialog — opened from minimap CTA */}
      <SiteLocationDialog
        orgId={orgId}
        siteId={siteId}
        initialLocation={{
          latitude: currentSite?.latitude ?? null,
          longitude: currentSite?.longitude ?? null,
          address: (currentSite as { address?: string | null } | undefined)?.address ?? null,
        }}
        open={locationDialogOpen}
        onOpenChange={setLocationDialogOpen}
      />
    </NaverMapsProvider>
  );
}
