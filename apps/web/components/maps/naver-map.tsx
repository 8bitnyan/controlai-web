'use client';

/**
 * NaverMap — reusable map container built on the Naver Maps JavaScript SDK.
 *
 * Must be rendered inside <NaverMapsProvider>.
 * Shows a loading skeleton while the SDK is initialising.
 * Shows an error card when the SDK failed to load.
 *
 * Markers are passed as a `markers` prop array; the component manages
 * their lifecycle (create on mount, update on change, destroy on unmount).
 */

import React, { useEffect, useRef, useCallback } from 'react';
import { useNaverMaps } from '@/components/providers/navermaps-provider';
import { Loader2, MapPin } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  /** HTML string rendered inside the marker. */
  content?: string;
  title?: string;
  onClick?: () => void;
  /** Allow the user to drag the marker to a new position. Defaults to false. */
  draggable?: boolean;
  /** Called with the new coordinates when the user finishes dragging. */
  onDragEnd?: (lat: number, lng: number) => void;
}

export interface NaverMapProps {
  /** Initial map center. */
  center?: { lat: number; lng: number };
  zoom?: number;
  /** Whether clicking the map places/moves a pin and calls onMapClick. */
  interactive?: boolean;
  onMapClick?: (lat: number, lng: number) => void;
  markers?: MapMarker[];
  className?: string;
}

/**
 * Renders a Naver map in the DOM and manages markers imperatively.
 */
export function NaverMap({
  center = { lat: 37.5665, lng: 126.978 },
  zoom = 13,
  interactive = false,
  onMapClick,
  markers = [],
  className,
}: NaverMapProps) {
  const { status } = useNaverMaps();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<naver.maps.Map | null>(null);
  const markerRefs = useRef<Map<string, naver.maps.Marker>>(new Map());
  const clickListenerRef = useRef<naver.maps.MapEventListener | null>(null);

  // ── Init map once SDK is ready ─────────────────────────────────────────────
  useEffect(() => {
    if (status !== 'ready' || !containerRef.current) return;
    if (mapRef.current) return; // already initialised

    const map = new window.naver!.maps.Map(containerRef.current, {
      center: new window.naver!.maps.LatLng(center.lat, center.lng),
      zoom,
      zoomControl: true,
      zoomControlOptions: { position: 'TOP_RIGHT' },
      mapDataControl: false,
    });

    mapRef.current = map;

    return () => {
      // Cleanup handled in unmount effect below
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // ── Destroy map on unmount ─────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      if (clickListenerRef.current) {
        window.naver?.maps.Event.removeListener(clickListenerRef.current);
      }
      markerRefs.current.forEach((m) => m.setMap(null));
      markerRefs.current.clear();
      // Naver's map.destroy() removes the DOM but we let React clean the container
      mapRef.current = null;
    };
  }, []);

  // ── Pan when center prop changes after init ────────────────────────────────
  useEffect(() => {
    if (status === 'ready' && mapRef.current) {
      mapRef.current.panTo(new window.naver!.maps.LatLng(center.lat, center.lng));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center.lat, center.lng, status]);

  // ── Click handler ──────────────────────────────────────────────────────────
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;

  useEffect(() => {
    if (!mapRef.current || !interactive) return;

    if (clickListenerRef.current) {
      window.naver?.maps.Event.removeListener(clickListenerRef.current);
      clickListenerRef.current = null;
    }

    clickListenerRef.current = mapRef.current.addListener(
      'click',
      (e: { coord: naver.maps.LatLng }) => {
        onMapClickRef.current?.(e.coord.lat(), e.coord.lng());
      },
    );

    return () => {
      if (clickListenerRef.current) {
        window.naver?.maps.Event.removeListener(clickListenerRef.current);
      }
      clickListenerRef.current = null;
    };
  }, [interactive, status]);

  // ── Sync markers ────────────────────────────────────────────────────────────
  const syncMarkers = useCallback(() => {
    if (!mapRef.current) return;
    const map = mapRef.current;

    const incomingIds = new Set(markers.map((m) => m.id));

    // Remove markers no longer in the list
    markerRefs.current.forEach((marker, id) => {
      if (!incomingIds.has(id)) {
        marker.setMap(null);
        markerRefs.current.delete(id);
      }
    });

    // Add or update markers
    markers.forEach((def) => {
      const existing = markerRefs.current.get(def.id);
      const latlng = new window.naver!.maps.LatLng(def.lat, def.lng);

      if (existing) {
        existing.setPosition(latlng);
        if (def.title) existing.setTitle(def.title);
      } else {
        const marker = new window.naver!.maps.Marker({
          position: latlng,
          map,
          title: def.title,
          icon: def.content
            ? {
                content: def.content,
                anchor: new window.naver!.maps.Point(16, 40),
              }
            : undefined,
          clickable: !!def.onClick,
          draggable: def.draggable ?? false,
        });

        if (def.onClick) {
          marker.addListener('click', def.onClick);
        }

        if (def.onDragEnd) {
          const handler = def.onDragEnd;
          marker.addListener('dragend', () => {
            const pos = marker.getPosition() as naver.maps.LatLng;
            handler(pos.lat(), pos.lng());
          });
        }

        markerRefs.current.set(def.id, marker);
      }
    });
  }, [markers]);

  useEffect(() => {
    if (status === 'ready' && mapRef.current) {
      syncMarkers();
    }
  }, [markers, status, syncMarkers]);

  // ── Render states ──────────────────────────────────────────────────────────

  if (status === 'loading') {
    return (
      <div className={cn('flex items-center justify-center bg-muted/40 rounded-lg', className)}>
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
        <span className="sr-only">Loading map…</span>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div
        className={cn(
          'flex flex-col items-center justify-center gap-2 bg-muted/40 rounded-lg text-muted-foreground',
          className,
        )}
        role="alert"
      >
        <MapPin className="h-8 w-8" aria-hidden />
        <p className="text-sm">Map unavailable</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={cn('isolate rounded-lg overflow-hidden', className)}
      aria-label="Naver map"
      role="application"
    />
  );
}
