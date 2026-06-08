'use client';

/**
 * FloorPlanPlacementDialog
 *
 * Full-screen centered dialog with the pins/placement list on the left and a
 * large Naver map on the right. Supports two entity types:
 *
 * - **Standalone plans** (no buildingId): draggable from sidebar onto the map
 *   to place; blue pins; drag to reposition; can be removed.
 * - **Buildings**: green pins on the map; draggable for repositioning; clicking
 *   the map pin or the sidebar row navigates to the building detail page. Not
 *   drag-and-droppable from sidebar (buildings are placed via the sidebar
 *   Place button like the FloorPlanSidebar component does).
 *
 * Floors (FloorPlans with buildingId set) are excluded from both pin and
 * sidebar display — their position is expressed on the building image, not the
 * geo map.
 *
 * Must be rendered inside <NaverMapsProvider>.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Loader2, MapPin, X } from 'lucide-react';
import { useNaverMaps } from '@/components/providers/navermaps-provider';
import { trpc } from '@/lib/trpc/client';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { BuildingGeoItem, FloorPlanGeoItem } from './floor-plan-geo-map';

// Re-export so callers can use the same types from one import.
export type { BuildingGeoItem, FloorPlanGeoItem };

const DND_KEY = 'application/floor-plan-id';

interface FloorPlanPlacementDialogProps {
  orgId: string;
  siteId: string;
  projectId?: string;
  siteCoordinate: { lat: number; lng: number } | null;
  /** Standalone floor plans only (buildingId == null). */
  floorPlans: FloorPlanGeoItem[];
  /** Buildings to show as green pins. */
  buildings?: BuildingGeoItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSetSiteLocation?: () => void;
}

// ─── Coordinate conversion helper ─────────────────────────────────────────────

interface NaverProjectionSubset {
  fromOffsetToCoord(offset: naver.maps.Point): unknown;
}

type NaverMapWithProjection = naver.maps.Map & {
  getElement(): HTMLElement;
  getProjection(): NaverProjectionSubset;
};

export function dropEventToLatLng(
  map: naver.maps.Map,
  e: { clientX: number; clientY: number },
): naver.maps.LatLng {
  const m = map as NaverMapWithProjection;
  const rect = m.getElement().getBoundingClientRect();
  return m.getProjection().fromOffsetToCoord(
    new window.naver!.maps.Point(e.clientX - rect.left, e.clientY - rect.top),
  ) as naver.maps.LatLng;
}

// ─── Marker HTML builders ──────────────────────────────────────────────────────

function buildFloorPlanMarkerContent(name: string): string {
  const label = name.length > 14 ? name.slice(0, 13) + '…' : name;
  return `
    <div style="display:flex;flex-direction:column;align-items:center;cursor:grab;user-select:none;">
      <div style="background:#3b82f6;color:#fff;border-radius:6px;padding:3px 7px;
        font-size:11px;font-weight:600;white-space:nowrap;
        box-shadow:0 2px 6px rgba(0,0,0,0.3);border:2px solid #fff;">${label}</div>
      <div style="width:0;height:0;border-left:5px solid transparent;
        border-right:5px solid transparent;border-top:7px solid #3b82f6;"></div>
    </div>`;
}

function buildBuildingMarkerContent(name: string): string {
  const label = name.length > 14 ? name.slice(0, 13) + '…' : name;
  return `
    <div style="display:flex;flex-direction:column;align-items:center;cursor:pointer;user-select:none;">
      <div style="background:#16a34a;color:#fff;border-radius:6px;padding:3px 7px;
        font-size:11px;font-weight:700;white-space:nowrap;
        box-shadow:0 2px 6px rgba(0,0,0,0.35);border:2px solid #fff;">🏢 ${label}</div>
      <div style="width:0;height:0;border-left:5px solid transparent;
        border-right:5px solid transparent;border-top:7px solid #16a34a;"></div>
    </div>`;
}

// ─── Map component ─────────────────────────────────────────────────────────────

interface PlacementMapProps {
  siteCoordinate: { lat: number; lng: number };
  floorPlans: FloorPlanGeoItem[];
  buildings: BuildingGeoItem[];
  onDrop: (floorPlanId: string, lat: number, lng: number) => void;
  onFloorPlanDragEnd: (floorPlanId: string, lat: number, lng: number) => void;
  onBuildingDragEnd: (buildingId: string, lat: number, lng: number) => void;
  onBuildingClick: (buildingId: string) => void;
}

function PlacementMap({
  siteCoordinate,
  floorPlans,
  buildings,
  onDrop,
  onFloorPlanDragEnd,
  onBuildingDragEnd,
  onBuildingClick,
}: PlacementMapProps) {
  const { status } = useNaverMaps();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<naver.maps.Map | null>(null);
  const fpMarkersRef = useRef<Map<string, naver.maps.Marker>>(new Map());
  const fpListenersRef = useRef<Map<string, naver.maps.MapEventListener>>(new Map());
  const bldMarkersRef = useRef<Map<string, naver.maps.Marker>>(new Map());
  const bldListenersRef = useRef<Map<string, naver.maps.MapEventListener[]>>(new Map());

  const onDropRef = useRef(onDrop);
  const onFloorPlanDragEndRef = useRef(onFloorPlanDragEnd);
  const onBuildingDragEndRef = useRef(onBuildingDragEnd);
  const onBuildingClickRef = useRef(onBuildingClick);
  useEffect(() => { onDropRef.current = onDrop; }, [onDrop]);
  useEffect(() => { onFloorPlanDragEndRef.current = onFloorPlanDragEnd; }, [onFloorPlanDragEnd]);
  useEffect(() => { onBuildingDragEndRef.current = onBuildingDragEnd; }, [onBuildingDragEnd]);
  useEffect(() => { onBuildingClickRef.current = onBuildingClick; }, [onBuildingClick]);

  // Init map
  useEffect(() => {
    if (status !== 'ready' || !containerRef.current || mapRef.current) return;

    const center = new window.naver!.maps.LatLng(siteCoordinate.lat, siteCoordinate.lng);
    const map = new window.naver!.maps.Map(containerRef.current, {
      center,
      zoom: 16,
      zoomControl: true,
      zoomControlOptions: { position: 'TOP_RIGHT' },
      mapDataControl: false,
    });
    mapRef.current = map;

    let cancelled = false;
    const raf1 = requestAnimationFrame(() => {
      const raf2 = requestAnimationFrame(() => {
        if (cancelled || !mapRef.current) return;
        (window.naver!.maps.Event as unknown as { trigger(t: unknown, e: string): void })
          .trigger(mapRef.current, 'resize');
        mapRef.current.setCenter(center);
      });
      return () => { cancelled = true; cancelAnimationFrame(raf2); };
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      fpListenersRef.current.forEach((l) => window.naver?.maps.Event.removeListener(l));
      fpListenersRef.current.clear();
      fpMarkersRef.current.forEach((m) => m.setMap(null));
      fpMarkersRef.current.clear();
      bldListenersRef.current.forEach((ls) => ls.forEach((l) => window.naver?.maps.Event.removeListener(l)));
      bldListenersRef.current.clear();
      bldMarkersRef.current.forEach((m) => m.setMap(null));
      bldMarkersRef.current.clear();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // Sync standalone floor-plan markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const placed = floorPlans.filter((fp) => fp.latitude != null && fp.longitude != null);
    const placedIds = new Set(placed.map((fp) => fp.id));

    fpMarkersRef.current.forEach((marker, id) => {
      if (!placedIds.has(id)) {
        const l = fpListenersRef.current.get(id);
        if (l) { window.naver?.maps.Event.removeListener(l); fpListenersRef.current.delete(id); }
        marker.setMap(null);
        fpMarkersRef.current.delete(id);
      }
    });

    for (const fp of placed) {
      const latlng = new window.naver!.maps.LatLng(fp.latitude!, fp.longitude!);
      const existing = fpMarkersRef.current.get(fp.id);
      if (existing) {
        existing.setPosition(latlng);
      } else {
        const marker = new window.naver!.maps.Marker({
          position: latlng,
          map,
          icon: { content: buildFloorPlanMarkerContent(fp.name), anchor: new window.naver!.maps.Point(0, 40) },
          draggable: true,
        });
        const listener = window.naver!.maps.Event.addListener(marker, 'dragend', (...args: unknown[]) => {
          const e = args[0] as { coord: naver.maps.LatLng };
          onFloorPlanDragEndRef.current(fp.id, e.coord.lat(), e.coord.lng());
        });
        fpMarkersRef.current.set(fp.id, marker);
        fpListenersRef.current.set(fp.id, listener as naver.maps.MapEventListener);
      }
    }
  }, [floorPlans]);

  // Sync building markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const placed = buildings.filter((b) => b.latitude != null && b.longitude != null);
    const placedIds = new Set(placed.map((b) => b.id));

    bldMarkersRef.current.forEach((marker, id) => {
      if (!placedIds.has(id)) {
        const ls = bldListenersRef.current.get(id) ?? [];
        ls.forEach((l) => window.naver?.maps.Event.removeListener(l));
        bldListenersRef.current.delete(id);
        marker.setMap(null);
        bldMarkersRef.current.delete(id);
      }
    });

    for (const b of placed) {
      const latlng = new window.naver!.maps.LatLng(b.latitude!, b.longitude!);
      const existing = bldMarkersRef.current.get(b.id);
      if (existing) {
        existing.setPosition(latlng);
      } else {
        const marker = new window.naver!.maps.Marker({
          position: latlng,
          map,
          icon: { content: buildBuildingMarkerContent(b.name), anchor: new window.naver!.maps.Point(0, 40) },
          draggable: true,
        });
        const dragListener = window.naver!.maps.Event.addListener(marker, 'dragend', (...args: unknown[]) => {
          const e = args[0] as { coord: naver.maps.LatLng };
          onBuildingDragEndRef.current(b.id, e.coord.lat(), e.coord.lng());
        });
        const clickListener = window.naver!.maps.Event.addListener(marker, 'click', () => {
          onBuildingClickRef.current(b.id);
        });
        bldMarkersRef.current.set(b.id, marker);
        bldListenersRef.current.set(b.id, [
          dragListener as naver.maps.MapEventListener,
          clickListener as naver.maps.MapEventListener,
        ]);
      }
    }
  }, [buildings]);

  if (status === 'loading') {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center bg-muted/40 rounded-lg">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
        <span className="sr-only">Loading map…</span>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 bg-muted/40 rounded-lg text-muted-foreground" role="alert">
        <MapPin className="h-8 w-8" aria-hidden />
        <p className="text-sm">Map unavailable</p>
      </div>
    );
  }

  function handleDragOver(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    const map = mapRef.current;
    if (!map) return;
    const floorPlanId = e.dataTransfer.getData(DND_KEY);
    if (!floorPlanId) return;
    const latlng = dropEventToLatLng(map, e);
    onDropRef.current(floorPlanId, latlng.lat(), latlng.lng());
  }

  return (
    <div
      ref={containerRef}
      className="isolate h-full w-full rounded-lg overflow-hidden border cursor-crosshair"
      aria-label="Drop a floor plan here to place it on the map. Building pins (green) can be dragged to reposition."
      role="application"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    />
  );
}

// ─── Map legend ────────────────────────────────────────────────────────────────

function MapLegend() {
  return (
    <div className="absolute bottom-3 left-3 flex items-center gap-3 bg-background/90 backdrop-blur-sm rounded-lg px-3 py-1.5 shadow-sm border text-xs text-muted-foreground pointer-events-none z-10">
      <span className="flex items-center gap-1">
        <span className="inline-block w-2.5 h-2.5 rounded-sm bg-blue-500" aria-hidden />
        Plan
      </span>
      <span className="flex items-center gap-1">
        <span className="inline-block w-2.5 h-2.5 rounded-sm bg-green-600" aria-hidden />
        Building
      </span>
    </div>
  );
}

// ─── Dialog sidebar ────────────────────────────────────────────────────────────

interface DialogSidebarProps {
  orgId: string;
  siteId: string;
  projectId?: string;
  floorPlans: FloorPlanGeoItem[];
  buildings: BuildingGeoItem[];
  onRemoveFloorPlan: (fp: FloorPlanGeoItem) => void;
  onPlaceBuilding: (b: BuildingGeoItem) => void;
  onRemoveBuilding: (b: BuildingGeoItem) => void;
  onNavigateToBuilding: (b: BuildingGeoItem) => void;
  removingFloorPlanId: string | undefined;
  removingBuildingId: string | undefined;
}

function DialogSidebar({
  floorPlans,
  buildings,
  onRemoveFloorPlan,
  onPlaceBuilding,
  onRemoveBuilding,
  onNavigateToBuilding,
  removingFloorPlanId,
  removingBuildingId,
}: DialogSidebarProps) {
  const placedFps = floorPlans.filter((fp) => fp.latitude != null && fp.longitude != null);
  const unplacedFps = floorPlans.filter((fp) => fp.latitude == null || fp.longitude == null);
  const placedBuildings = buildings.filter((b) => b.latitude != null && b.longitude != null);
  const unplacedBuildings = buildings.filter((b) => b.latitude == null || b.longitude == null);

  function handleDragStart(e: React.DragEvent<HTMLDivElement>, id: string) {
    e.dataTransfer.setData(DND_KEY, id);
    e.dataTransfer.effectAllowed = 'move';
  }

  const totalPlaced = placedFps.length + placedBuildings.length;
  const totalUnplaced = unplacedFps.length + unplacedBuildings.length;

  return (
    <aside className="w-64 border-r bg-background flex flex-col overflow-hidden" aria-label="Plans and buildings placement list">
      <div className="px-4 py-3 border-b">
        <h3 className="text-sm font-semibold">Plans &amp; Buildings</h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          {totalPlaced} placed · {totalUnplaced} unplaced
        </p>
      </div>

      <div className="flex-1 overflow-y-auto divide-y">
        {/* ── Buildings section ── */}
        {buildings.length > 0 && (
          <>
            <div className="px-4 py-2 bg-green-50 dark:bg-green-950/30">
              <span className="text-xs font-semibold text-green-700 dark:text-green-400 uppercase tracking-wide flex items-center gap-1">
                <Building2 className="h-3 w-3" aria-hidden />
                Buildings
              </span>
            </div>
            {placedBuildings.map((b) => (
              <div key={b.id} className="flex items-center gap-2 px-3 py-2.5 hover:bg-accent/60 transition-colors group">
                <MapPin className="h-4 w-4 shrink-0 text-green-600" aria-hidden />
                <div className="flex-1 min-w-0">
                  <button
                    type="button"
                    className="text-sm font-medium truncate text-left hover:underline"
                    onClick={() => onNavigateToBuilding(b)}
                    aria-label={`Navigate to ${b.name} building page`}
                  >
                    {b.name}
                  </button>
                  <div className="text-xs text-muted-foreground font-mono">
                    {b.latitude?.toFixed(4)}, {b.longitude?.toFixed(4)}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                  onClick={() => onRemoveBuilding(b)}
                  disabled={removingBuildingId === b.id}
                  aria-label={`Remove ${b.name} from map`}
                  title="Remove from map"
                >
                  <X className="h-3 w-3" aria-hidden />
                </Button>
              </div>
            ))}
            {unplacedBuildings.map((b) => (
              <div key={b.id} className="flex items-center gap-2 px-3 py-2.5 hover:bg-accent/60 transition-colors">
                <MapPin className="h-4 w-4 shrink-0 text-muted-foreground/40" aria-hidden />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate text-muted-foreground">{b.name}</div>
                  <div className="text-xs text-muted-foreground/60">Not placed</div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 text-xs px-2 shrink-0"
                  onClick={() => onPlaceBuilding(b)}
                  disabled={removingBuildingId === b.id}
                  aria-label={`Place ${b.name} at site center`}
                >
                  Place
                </Button>
              </div>
            ))}
          </>
        )}

        {/* ── Standalone plans section ── */}
        {floorPlans.length > 0 && (
          <>
            <div className="px-4 py-2 bg-blue-50 dark:bg-blue-950/30">
              <span className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase tracking-wide flex items-center gap-1">
                <MapPin className="h-3 w-3" aria-hidden />
                Plans
              </span>
            </div>
            {unplacedFps.map((fp) => (
              <div
                key={fp.id}
                draggable
                onDragStart={(e) => handleDragStart(e, fp.id)}
                className="flex items-center gap-2 px-3 py-2.5 hover:bg-accent/60 transition-colors cursor-grab active:cursor-grabbing"
                data-floor-plan-id={fp.id}
              >
                <MapPin className="h-4 w-4 shrink-0 text-muted-foreground/40" aria-hidden />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate text-muted-foreground">{fp.name}</div>
                  <div className="text-xs text-muted-foreground/60">Drag onto map to place</div>
                </div>
              </div>
            ))}
            {placedFps.map((fp) => (
              <div key={fp.id} className="flex items-center gap-2 px-3 py-2.5 hover:bg-accent/60 transition-colors group">
                <MapPin className="h-4 w-4 shrink-0 text-blue-500/60" aria-hidden />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{fp.name}</div>
                  <div className="text-xs text-muted-foreground font-mono truncate">
                    {fp.latitude?.toFixed(4)}, {fp.longitude?.toFixed(4)}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                  onClick={() => onRemoveFloorPlan(fp)}
                  disabled={removingFloorPlanId === fp.id}
                  aria-label={`Remove ${fp.name} from map`}
                  title="Remove from map"
                >
                  <X className="h-3 w-3" aria-hidden />
                </Button>
              </div>
            ))}
          </>
        )}

        {floorPlans.length === 0 && buildings.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-center gap-2 text-muted-foreground px-4">
            <MapPin className="h-6 w-6 opacity-40" aria-hidden />
            <p className="text-xs">No plans or buildings yet. Add some to place them on the map.</p>
          </div>
        )}
      </div>
    </aside>
  );
}

// ─── Main dialog ───────────────────────────────────────────────────────────────

export function FloorPlanPlacementDialog({
  orgId,
  siteId,
  projectId,
  siteCoordinate,
  floorPlans,
  buildings = [],
  open,
  onOpenChange,
  onSetSiteLocation,
}: FloorPlanPlacementDialogProps) {
  const router = useRouter();
  const utils = trpc.useUtils();

  const setFloorPlanLocation = trpc.floorPlan.setLocation.useMutation({
    onSuccess: () => { utils.floorPlan.list.invalidate({ orgId, siteId }); },
  });

  const setBuildingLocation = trpc.building.setLocation.useMutation({
    onSuccess: () => { utils.building.list.invalidate({ orgId, siteId }); },
  });

  const [localFloorPlans, setLocalFloorPlans] = useState<FloorPlanGeoItem[]>(floorPlans);
  const [localBuildings, setLocalBuildings] = useState<BuildingGeoItem[]>(buildings);

  useEffect(() => { setLocalFloorPlans(floorPlans); }, [floorPlans]);
  useEffect(() => { setLocalBuildings(buildings); }, [buildings]);

  function handleDrop(floorPlanId: string, lat: number, lng: number) {
    setLocalFloorPlans((prev) =>
      prev.map((fp) => (fp.id === floorPlanId ? { ...fp, latitude: lat, longitude: lng } : fp)),
    );
    setFloorPlanLocation.mutate({ orgId, floorPlanId, latitude: lat, longitude: lng });
  }

  function handleFloorPlanDragEnd(floorPlanId: string, lat: number, lng: number) {
    setLocalFloorPlans((prev) =>
      prev.map((fp) => (fp.id === floorPlanId ? { ...fp, latitude: lat, longitude: lng } : fp)),
    );
    setFloorPlanLocation.mutate({ orgId, floorPlanId, latitude: lat, longitude: lng });
  }

  function handleRemoveFloorPlan(fp: FloorPlanGeoItem) {
    setLocalFloorPlans((prev) =>
      prev.map((f) => (f.id === fp.id ? { ...f, latitude: null, longitude: null } : f)),
    );
    setFloorPlanLocation.mutate({ orgId, floorPlanId: fp.id, latitude: null, longitude: null });
  }

  function handleBuildingDragEnd(buildingId: string, lat: number, lng: number) {
    setLocalBuildings((prev) =>
      prev.map((b) => (b.id === buildingId ? { ...b, latitude: lat, longitude: lng } : b)),
    );
    setBuildingLocation.mutate({ orgId, buildingId, latitude: lat, longitude: lng });
  }

  function handlePlaceBuilding(b: BuildingGeoItem) {
    // Place at site center
    if (!siteCoordinate) return;
    const { lat, lng } = siteCoordinate;
    setLocalBuildings((prev) =>
      prev.map((bld) => (bld.id === b.id ? { ...bld, latitude: lat, longitude: lng } : bld)),
    );
    setBuildingLocation.mutate({ orgId, buildingId: b.id, latitude: lat, longitude: lng });
  }

  function handleRemoveBuilding(b: BuildingGeoItem) {
    setLocalBuildings((prev) =>
      prev.map((bld) => (bld.id === b.id ? { ...bld, latitude: null, longitude: null } : bld)),
    );
    setBuildingLocation.mutate({ orgId, buildingId: b.id, latitude: null, longitude: null });
  }

  function handleNavigateToBuilding(b: BuildingGeoItem) {
    onOpenChange(false);
    router.push(`/orgs/${orgId}/projects/${projectId}/sites/${siteId}/floor-plans/buildings/${b.id}`);
  }

  function handleBuildingClick(buildingId: string) {
    const b = localBuildings.find((bld) => bld.id === buildingId);
    if (b) handleNavigateToBuilding(b);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn('max-w-5xl w-[90vw] p-0 gap-0 overflow-hidden')}>
        <DialogHeader className="px-6 py-4 border-b">
          <DialogTitle>Place Plans &amp; Buildings on Map</DialogTitle>
          <DialogDescription>
            Drag a plan from the list onto the map to place it. Drag any pin to move it. Click a
            building pin or name to navigate to that building. Building pins are
            <span className="text-green-600 font-semibold"> green</span>; plan pins are
            <span className="text-blue-500 font-semibold"> blue</span>.
          </DialogDescription>
        </DialogHeader>

        <div className="flex h-[70vh]">
          {/* Sidebar (pins list) — left */}
          <DialogSidebar
            orgId={orgId}
            siteId={siteId}
            projectId={projectId}
            floorPlans={localFloorPlans}
            buildings={localBuildings}
            onRemoveFloorPlan={handleRemoveFloorPlan}
            onPlaceBuilding={handlePlaceBuilding}
            onRemoveBuilding={handleRemoveBuilding}
            onNavigateToBuilding={handleNavigateToBuilding}
            removingFloorPlanId={
              setFloorPlanLocation.isPending ? setFloorPlanLocation.variables?.floorPlanId : undefined
            }
            removingBuildingId={
              setBuildingLocation.isPending ? (setBuildingLocation.variables as { buildingId?: string })?.buildingId : undefined
            }
          />

          {/* Map area — right */}
          {!siteCoordinate ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 bg-muted/40 text-muted-foreground p-8">
              <MapPin className="h-8 w-8 opacity-50" aria-hidden />
              <p className="text-sm text-center max-w-xs leading-relaxed">
                Set the site location first to place plans and buildings on the map.
              </p>
              {onSetSiteLocation && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    onOpenChange(false);
                    onSetSiteLocation();
                  }}
                >
                  <MapPin className="h-3.5 w-3.5 mr-1.5" aria-hidden />
                  Set site location
                </Button>
              )}
            </div>
          ) : (
            <div className="flex-1 p-4 flex flex-col min-h-0 relative">
              <PlacementMap
                siteCoordinate={siteCoordinate}
                floorPlans={localFloorPlans}
                buildings={localBuildings}
                onDrop={handleDrop}
                onFloorPlanDragEnd={handleFloorPlanDragEnd}
                onBuildingDragEnd={handleBuildingDragEnd}
                onBuildingClick={handleBuildingClick}
              />
              <MapLegend />
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
