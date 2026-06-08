'use client';

/**
 * SiteLocationPicker
 *
 * An embedded Naver map where clicking places/moves a single pin.
 * Writes lat/lng (and optionally address via reverse geocoding) back
 * to the parent form via `onChange`.
 *
 * Must be rendered inside <NaverMapsProvider>.
 *
 * Reverse geocoding fires when the user drops a pin. If
 * NAVER_MAP_CLIENT_SECRET is not configured on the server, the server
 * will skip the geocode; the picker gracefully handles a null address.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useNaverMaps } from '@/components/providers/navermaps-provider';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface LocationValue {
  latitude: number;
  longitude: number;
  address?: string | null;
}

interface GeoSearchResult {
  address: string;
  roadAddress: string | null;
  latitude: number;
  longitude: number;
}

/** Forward-geocode an address query via our server-side route. */
async function searchAddress(query: string): Promise<GeoSearchResult[]> {
  try {
    const res = await fetch(`/api/geo/search?query=${encodeURIComponent(query)}`);
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: GeoSearchResult[] };
    return json.results ?? [];
  } catch {
    return [];
  }
}

interface SiteLocationPickerProps {
  value?: LocationValue | null;
  onChange: (location: LocationValue | null) => void;
  className?: string;
}

/** Reverse-geocode a lat/lng via our server-side route to keep secrets off the client. */
async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await fetch(
      `/api/geo/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`,
    );
    if (!res.ok) return null;
    const json = await res.json() as { address?: string | null };
    return json.address ?? null;
  } catch {
    return null;
  }
}

/**
 * Build the HTML for the custom pin marker.
 * Uses a simple emoji-style indicator; swappable for an SVG icon.
 */
function buildPinContent(lat: number, lng: number): string {
  return `
    <div style="
      display:flex;
      flex-direction:column;
      align-items:center;
      cursor:pointer;
      user-select:none;
    ">
      <div style="
        background:#2563eb;
        color:#fff;
        border-radius:50%;
        width:28px;height:28px;
        display:flex;align-items:center;justify-content:center;
        font-size:16px;
        box-shadow:0 2px 8px rgba(0,0,0,0.3);
        border:2px solid #fff;
      ">📍</div>
      <div style="
        font-size:10px;color:#1e40af;
        background:rgba(255,255,255,0.9);
        border-radius:3px;padding:1px 4px;margin-top:2px;
        white-space:nowrap;
      ">${lat.toFixed(5)}, ${lng.toFixed(5)}</div>
    </div>
  `;
}

export function SiteLocationPicker({
  value,
  onChange,
  className,
}: SiteLocationPickerProps) {
  const { status } = useNaverMaps();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<naver.maps.Map | null>(null);
  const markerRef = useRef<naver.maps.Marker | null>(null);
  const clickListenerRef = useRef<naver.maps.MapEventListener | null>(null);
  const [geocoding, setGeocoding] = useState(false);

  // Address search state
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<GeoSearchResult[] | null>(null);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || searching) return;
    setSearching(true);
    const found = await searchAddress(trimmed);
    setSearching(false);
    setResults(found);
  }

  function handleSelectResult(r: GeoSearchResult) {
    setResults(null);
    setQuery(r.roadAddress || r.address);
    onChange({ latitude: r.latitude, longitude: r.longitude, address: r.roadAddress || r.address });
  }

  // ── Init map ────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (status !== 'ready' || !containerRef.current || mapRef.current) return;

    const initialCenter = value
      ? new window.naver!.maps.LatLng(value.latitude, value.longitude)
      : new window.naver!.maps.LatLng(37.5665, 126.978); // Seoul default

    const map = new window.naver!.maps.Map(containerRef.current, {
      center: initialCenter,
      zoom: value ? 15 : 12,
      zoomControl: true,
      zoomControlOptions: { position: 'TOP_RIGHT' },
      mapDataControl: false,
    });

    mapRef.current = map;

    // Place initial pin if value exists
    if (value) {
      markerRef.current = new window.naver!.maps.Marker({
        position: initialCenter,
        map,
        icon: {
          content: buildPinContent(value.latitude, value.longitude),
          anchor: new window.naver!.maps.Point(14, 42),
        },
      });
    }

    // Click to place/move pin
    clickListenerRef.current = map.addListener(
      'click',
      async (e: { coord: naver.maps.LatLng }) => {
        const lat = e.coord.lat();
        const lng = e.coord.lng();
        const latlng = new window.naver!.maps.LatLng(lat, lng);
        const content = buildPinContent(lat, lng);

        // Dismiss any open search results when picking directly on the map
        setResults(null);

        if (markerRef.current) {
          markerRef.current.setPosition(latlng);
          // Update icon content to refresh coordinates display
          markerRef.current.setIcon({
            content,
            anchor: new window.naver!.maps.Point(14, 42),
          });
        } else {
          markerRef.current = new window.naver!.maps.Marker({
            position: latlng,
            map,
            icon: {
              content,
              anchor: new window.naver!.maps.Point(14, 42),
            },
          });
        }

        // Optimistic update without address
        onChange({ latitude: lat, longitude: lng, address: null });

        // Reverse geocode (best-effort)
        setGeocoding(true);
        const address = await reverseGeocode(lat, lng);
        setGeocoding(false);
        onChange({ latitude: lat, longitude: lng, address });
      },
    );

    return () => {
      if (clickListenerRef.current) {
        window.naver?.maps.Event.removeListener(clickListenerRef.current);
      }
      clickListenerRef.current = null;
      markerRef.current?.setMap(null);
      markerRef.current = null;
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // ── Sync pin when value changes externally ─────────────────────────────────
  useEffect(() => {
    if (!mapRef.current) return;

    if (!value) {
      markerRef.current?.setMap(null);
      markerRef.current = null;
      return;
    }

    const latlng = new window.naver!.maps.LatLng(value.latitude, value.longitude);
    if (markerRef.current) {
      markerRef.current.setPosition(latlng);
    } else {
      markerRef.current = new window.naver!.maps.Marker({
        position: latlng,
        map: mapRef.current,
        icon: {
          content: buildPinContent(value.latitude, value.longitude),
          anchor: new window.naver!.maps.Point(14, 42),
        },
      });
    }
    mapRef.current.setCenter(latlng);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.latitude, value?.longitude]);

  // ── Loading / error states ──────────────────────────────────────────────────
  if (status === 'loading') {
    return (
      <div
        className={cn(
          'flex items-center justify-center bg-muted/40 rounded-lg h-64',
          className,
        )}
      >
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
        <span className="sr-only">Loading map…</span>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div
        className={cn(
          'flex flex-col items-center justify-center gap-2 bg-muted/40 rounded-lg h-40 text-muted-foreground',
          className,
        )}
        role="alert"
      >
        <MapPin className="h-8 w-8" aria-hidden />
        <p className="text-sm">Map unavailable — enter coordinates manually</p>
      </div>
    );
  }

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {/* Address search */}
      <div className="relative">
        <form onSubmit={handleSearch} className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none"
              aria-hidden
            />
            <Input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search an address (e.g. 서울특별시 강남구 …)"
              className="pl-8 h-9"
              aria-label="Search for an address"
            />
          </div>
          <Button type="submit" size="sm" variant="secondary" disabled={searching || !query.trim()}>
            {searching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : 'Search'}
          </Button>
        </form>

        {/* Results dropdown */}
        {results !== null && (
          <div className="absolute z-20 mt-1 w-full rounded-lg border bg-popover shadow-md max-h-56 overflow-y-auto">
            {results.length === 0 ? (
              <p className="px-3 py-2.5 text-xs text-muted-foreground">
                No results found. Try a different address, or click the map directly.
              </p>
            ) : (
              <ul role="listbox" aria-label="Address search results">
                {results.map((r, i) => (
                  <li key={`${r.latitude},${r.longitude},${i}`}>
                    <button
                      type="button"
                      onClick={() => handleSelectResult(r)}
                      className="w-full text-left px-3 py-2 hover:bg-accent transition-colors focus-visible:outline-none focus-visible:bg-accent"
                    >
                      <div className="text-sm font-medium truncate">
                        {r.roadAddress || r.address}
                      </div>
                      {r.roadAddress && r.address !== r.roadAddress && (
                        <div className="text-xs text-muted-foreground truncate">{r.address}</div>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Map container */}
      <div
        ref={containerRef}
        className="isolate rounded-lg overflow-hidden border h-64 w-full cursor-crosshair"
        aria-label="Click on the map to place the site pin"
        role="application"
      />

      {/* Instructions / status row */}
      <div className="flex items-center justify-between gap-2 min-h-[24px]">
        <p className="text-xs text-muted-foreground">
          {value
            ? `📍 ${value.latitude.toFixed(5)}, ${value.longitude.toFixed(5)}`
            : 'Click the map to pin the site location.'}
          {geocoding && (
            <span className="ml-1.5 inline-flex items-center gap-1 text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
              Looking up address…
            </span>
          )}
          {value?.address && !geocoding && (
            <span className="ml-1.5 text-foreground">{value.address}</span>
          )}
        </p>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 gap-1 text-xs px-2"
            onClick={() => {
              markerRef.current?.setMap(null);
              markerRef.current = null;
              onChange(null);
            }}
            aria-label="Remove site location pin"
          >
            <X className="h-3 w-3" aria-hidden />
            Clear
          </Button>
        )}
      </div>
    </div>
  );
}
