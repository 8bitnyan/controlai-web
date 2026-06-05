'use client';

/**
 * FloorPlanPlacementDialog
 *
 * Full-screen centered dialog with a large Naver map on the left and a
 * sidebar on the right. The user drags an unplaced floor plan from the
 * sidebar and drops it on the map; it is placed at the drop location.
 *
 * Placed floor plans show as draggable pins (drag to reposition) and can
 * be removed via the sidebar Remove button.
 *
 * When the parent site has no coordinate the component shows a gating
 * empty state instead of a map.
 *
 * Must be rendered inside <NaverMapsProvider>.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, X } from 'lucide-react';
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
import type { FloorPlanGeoItem } from './floor-plan-geo-map';

// Re-export so callers can use the same type from one import.
export type { FloorPlanGeoItem };

const DND_KEY = 'application/floor-plan-id';

interface FloorPlanPlacementDialogProps {
  orgId: string;
  siteId: string;
  siteCoordinate: { lat: number; lng: number } | null;
  floorPlans: FloorPlanGeoItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSetSiteLocation?: () => void;
}

// ─── Coordinate conversion helper ─────────────────────────────────────────────

/** Subset of the Naver projection API needed for pixel→coord conversion. */
interface NaverProjectionSubset {
  fromOffsetToCoord(offset: naver.maps.Point): unknown;
}

/**
 * The public `naver.maps.Map` typings omit the imperative DOM/projection
 * accessors used here. This narrowed intersection expresses what the SDK
 * actually provides at runtime without suppressing all type-checking.
 */
type NaverMapWithProjection = naver.maps.Map & {
  getElement(): HTMLElement;
  getProjection(): NaverProjectionSubset;
};

/**
 * Convert a browser drag/mouse event clientX/clientY to a Naver LatLng by
 * computing the container-relative offset and using the map projection.
 */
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

// ─── Marker HTML builder (mirrors floor-plan-geo-map) ─────────────────────────

function buildMarkerContent(name: string): string {
  const label = name.length > 14 ? name.slice(0, 13) + '…' : name;
  return `
    <div style="
      display:flex;flex-direction:column;align-items:center;
      cursor:grab;user-select:none;
    ">
      <div style="
        background:#3b82f6;color:#fff;border-radius:6px;padding:3px 7px;
        font-size:11px;font-weight:600;white-space:nowrap;
        box-shadow:0 2px 6px rgba(0,0,0,0.3);border:2px solid #fff;
      ">${label}</div>
      <div style="
        width:0;height:0;
        border-left:5px solid transparent;
        border-right:5px solid transparent;
        border-top:7px solid #3b82f6;
      "></div>
    </div>
  `;
}

// ─── Managed map component ─────────────────────────────────────────────────────

interface PlacementMapProps {
  siteCoordinate: { lat: number; lng: number };
  floorPlans: FloorPlanGeoItem[];
  onDrop: (floorPlanId: string, lat: number, lng: number) => void;
  onMarkerDragEnd: (floorPlanId: string, lat: number, lng: number) => void;
}

function PlacementMap({
  siteCoordinate,
  floorPlans,
  onDrop,
  onMarkerDragEnd,
}: PlacementMapProps) {
  const { status } = useNaverMaps();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<naver.maps.Map | null>(null);
  const markersRef = useRef<Map<string, naver.maps.Marker>>(new Map());
  // Track listener handles so they can be removed on cleanup.
  const markerListenersRef = useRef<Map<string, naver.maps.MapEventListener>>(new Map());

  // Stable refs for callbacks to avoid re-initialising the map.
  const onDropRef = useRef(onDrop);
  const onMarkerDragEndRef = useRef(onMarkerDragEnd);
  useEffect(() => { onDropRef.current = onDrop; }, [onDrop]);
  useEffect(() => { onMarkerDragEndRef.current = onMarkerDragEnd; }, [onMarkerDragEnd]);

  // ── Init map ─────────────────────────────────────────────────────────────────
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

    // Radix Dialog applies an open animation that may leave the container at
    // zero size when the Naver Map constructor first measures it. Trigger a
    // resize after two animation frames so tiles are rendered once the
    // container has reached its final laid-out dimensions.
    let cancelled = false;
    let raf1: number;
    let raf2: number;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (cancelled || !mapRef.current) return;
        // `trigger` is not in the TS typings but exists in the runtime SDK.
        (window.naver!.maps.Event as unknown as { trigger(t: unknown, e: string): void })
          .trigger(mapRef.current, 'resize');
        mapRef.current.setCenter(center);
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);

      // Remove all marker listeners
      markerListenersRef.current.forEach((listener) => {
        window.naver?.maps.Event.removeListener(listener);
      });
      markerListenersRef.current.clear();

      // Remove all markers
      markersRef.current.forEach((marker) => marker.setMap(null));
      markersRef.current.clear();

      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // ── Sync markers with placed floor plans ──────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const placedFloorPlans = floorPlans.filter(
      (fp) => fp.latitude != null && fp.longitude != null,
    );
    const placedIds = new Set(placedFloorPlans.map((fp) => fp.id));

    // Remove markers for floor plans no longer placed.
    markersRef.current.forEach((marker, id) => {
      if (!placedIds.has(id)) {
        const listener = markerListenersRef.current.get(id);
        if (listener) {
          window.naver?.maps.Event.removeListener(listener);
          markerListenersRef.current.delete(id);
        }
        marker.setMap(null);
        markersRef.current.delete(id);
      }
    });

    // Add or update markers.
    for (const fp of placedFloorPlans) {
      const latlng = new window.naver!.maps.LatLng(fp.latitude!, fp.longitude!);
      const existing = markersRef.current.get(fp.id);

      if (existing) {
        existing.setPosition(latlng);
      } else {
        const marker = new window.naver!.maps.Marker({
          position: latlng,
          map,
          icon: {
            content: buildMarkerContent(fp.name),
            anchor: new window.naver!.maps.Point(0, 40),
          },
          draggable: true,
        });

        const listener = window.naver!.maps.Event.addListener(
          marker,
          'dragend',
          (...args: unknown[]) => {
            const e = args[0] as { coord: naver.maps.LatLng };
            onMarkerDragEndRef.current(fp.id, e.coord.lat(), e.coord.lng());
          },
        );

        markersRef.current.set(fp.id, marker);
        markerListenersRef.current.set(fp.id, listener as naver.maps.MapEventListener);
      }
    }
  }, [floorPlans]);

  // ── Loading / error ───────────────────────────────────────────────────────────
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
      <div
        className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 bg-muted/40 rounded-lg text-muted-foreground"
        role="alert"
      >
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
      className="h-full w-full rounded-lg overflow-hidden border cursor-crosshair"
      aria-label="Drop a floor plan here to place it on the map"
      role="application"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    />
  );
}

// ─── Dialog sidebar ────────────────────────────────────────────────────────────

interface DialogSidebarProps {
  orgId: string;
  siteId: string;
  floorPlans: FloorPlanGeoItem[];
  onRemove: (fp: FloorPlanGeoItem) => void;
  removing: boolean;
  removingId: string | undefined;
}

function DialogSidebar({
  floorPlans,
  onRemove,
  removing,
  removingId,
}: DialogSidebarProps) {
  const placed = floorPlans.filter((fp) => fp.latitude != null && fp.longitude != null);
  const unplaced = floorPlans.filter((fp) => fp.latitude == null || fp.longitude == null);

  function handleDragStart(e: React.DragEvent<HTMLDivElement>, id: string) {
    e.dataTransfer.setData(DND_KEY, id);
    e.dataTransfer.effectAllowed = 'move';
  }

  return (
    <aside
      className="w-64 border-l bg-background flex flex-col overflow-hidden"
      aria-label="Floor plans placement list"
    >
      <div className="px-4 py-3 border-b">
        <h3 className="text-sm font-semibold">Floor Plans</h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          {placed.length} placed · {unplaced.length} unplaced
        </p>
      </div>

      <div className="flex-1 overflow-y-auto divide-y">
        {/* Unplaced section — draggable rows */}
        {unplaced.length > 0 && (
          <>
            <div className="px-4 py-2 bg-muted/40">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Unplaced
              </span>
            </div>
            {unplaced.map((fp) => (
              <div
                key={fp.id}
                draggable
                onDragStart={(e) => handleDragStart(e, fp.id)}
                className="flex items-center gap-2 px-3 py-2.5 hover:bg-accent/60 transition-colors cursor-grab active:cursor-grabbing"
                data-floor-plan-id={fp.id}
              >
                <MapPin className="h-4 w-4 shrink-0 text-muted-foreground/40" aria-hidden />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate text-muted-foreground">
                    {fp.name}
                  </div>
                  <div className="text-xs text-muted-foreground/60">Drag onto map to place</div>
                </div>
              </div>
            ))}
          </>
        )}

        {/* Placed section */}
        {placed.length > 0 && (
          <>
            <div className="px-4 py-2 bg-muted/40">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Placed
              </span>
            </div>
            {placed.map((fp) => (
              <div
                key={fp.id}
                className="flex items-center gap-2 px-3 py-2.5 hover:bg-accent/60 transition-colors group"
              >
                <MapPin className="h-4 w-4 shrink-0 text-primary/60" aria-hidden />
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
                  onClick={() => onRemove(fp)}
                  disabled={removing && removingId === fp.id}
                  aria-label={`Remove ${fp.name} from map`}
                  title="Remove from map"
                >
                  <X className="h-3 w-3" aria-hidden />
                </Button>
              </div>
            ))}
          </>
        )}

        {floorPlans.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-center gap-2 text-muted-foreground px-4">
            <MapPin className="h-6 w-6 opacity-40" aria-hidden />
            <p className="text-xs">No floor plans yet. Upload one to get started.</p>
          </div>
        )}
      </div>
    </aside>
  );
}

// ─── Main dialog component ─────────────────────────────────────────────────────

export function FloorPlanPlacementDialog({
  orgId,
  siteId,
  siteCoordinate,
  floorPlans,
  open,
  onOpenChange,
  onSetSiteLocation,
}: FloorPlanPlacementDialogProps) {
  const utils = trpc.useUtils();
  const setLocation = trpc.floorPlan.setLocation.useMutation({
    onSuccess: () => {
      utils.floorPlan.list.invalidate({ orgId, siteId });
    },
  });

  // Local optimistic copy of placements for fast pin feedback.
  const [localFloorPlans, setLocalFloorPlans] = useState<FloorPlanGeoItem[]>(floorPlans);

  // Keep local copy in sync with incoming prop (e.g. after successful mutation).
  useEffect(() => {
    setLocalFloorPlans(floorPlans);
  }, [floorPlans]);

  function handleDrop(floorPlanId: string, lat: number, lng: number) {
    // Optimistic update.
    setLocalFloorPlans((prev) =>
      prev.map((fp) => (fp.id === floorPlanId ? { ...fp, latitude: lat, longitude: lng } : fp)),
    );
    setLocation.mutate({ orgId, floorPlanId, latitude: lat, longitude: lng });
  }

  function handleMarkerDragEnd(floorPlanId: string, lat: number, lng: number) {
    setLocalFloorPlans((prev) =>
      prev.map((fp) => (fp.id === floorPlanId ? { ...fp, latitude: lat, longitude: lng } : fp)),
    );
    setLocation.mutate({ orgId, floorPlanId, latitude: lat, longitude: lng });
  }

  function handleRemove(fp: FloorPlanGeoItem) {
    setLocalFloorPlans((prev) =>
      prev.map((f) => (f.id === fp.id ? { ...f, latitude: null, longitude: null } : f)),
    );
    setLocation.mutate({ orgId, floorPlanId: fp.id, latitude: null, longitude: null });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn('max-w-5xl w-[90vw] p-0 gap-0 overflow-hidden')}>
        <DialogHeader className="px-6 py-4 border-b">
          <DialogTitle>Place Floor Plans on Map</DialogTitle>
          <DialogDescription>
            Drag a floor plan from the list onto the map to place it. Drag a pin to move it.
          </DialogDescription>
        </DialogHeader>

        <div className="flex h-[70vh]">
          {/* Map area */}
          {!siteCoordinate ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 bg-muted/40 text-muted-foreground p-8">
              <MapPin className="h-8 w-8 opacity-50" aria-hidden />
              <p className="text-sm text-center max-w-xs leading-relaxed">
                Set the site location first to place floor plans on the map.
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
            <div className="flex-1 p-4 flex flex-col min-h-0">
              <PlacementMap
                siteCoordinate={siteCoordinate}
                floorPlans={localFloorPlans}
                onDrop={handleDrop}
                onMarkerDragEnd={handleMarkerDragEnd}
              />
            </div>
          )}

          {/* Sidebar */}
          <DialogSidebar
            orgId={orgId}
            siteId={siteId}
            floorPlans={localFloorPlans}
            onRemove={handleRemove}
            removing={setLocation.isPending}
            removingId={setLocation.variables?.floorPlanId}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
