'use client';

/**
 * ProjectMapView
 *
 * Renders every Site of a project as a Naver map marker at its lat/lng.
 * Sites without coordinates appear in an "unplaced" side panel.
 *
 * Clicking a marker navigates to that site's floor-plans index.
 * Marker color reflects aggregate online/offline state (no SSE — static snapshot).
 *
 * Must be rendered inside <NaverMapsProvider>.
 */

import React, { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { NaverMap, type MapMarker } from '@/components/maps/naver-map';
import { Badge } from '@/components/ui/badge';
import { MapPin, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { trpc } from '@/lib/trpc/client';

export interface ProjectSite {
  id: string;
  name: string;
  latitude?: number | null;
  longitude?: number | null;
  address?: string | null;
  deviceCount?: number;
  /** Rough aggregate state — pre-computed by the server. */
  onlineCount?: number;
  offlineCount?: number;
}

interface ProjectMapViewProps {
  orgId: string;
  projectId: string;
  sites: ProjectSite[];
  className?: string;
}

/** Build a custom HTML marker bubble for a site. */
function buildMarkerContent(site: ProjectSite): string {
  const total = (site.deviceCount ?? 0);
  const online = (site.onlineCount ?? 0);
  const offline = (site.offlineCount ?? total);
  const color = total === 0 ? '#6b7280' : online > 0 ? '#16a34a' : '#6b7280';

  return `
    <div style="
      display:flex;flex-direction:column;align-items:center;cursor:pointer;
      user-select:none;
    ">
      <div style="
        background:${color};color:#fff;border-radius:8px;padding:4px 8px;
        font-size:12px;font-weight:600;white-space:nowrap;
        box-shadow:0 2px 8px rgba(0,0,0,0.25);border:2px solid #fff;
        min-width:80px;text-align:center;
      ">
        <div>${site.name.length > 16 ? site.name.slice(0, 15) + '…' : site.name}</div>
        <div style="font-size:10px;font-weight:400;margin-top:1px;opacity:0.9">
          ${total} device${total !== 1 ? 's' : ''}
          ${online > 0 ? ` · ${online} online` : ''}
        </div>
      </div>
      <!-- Pointer arrow -->
      <div style="
        width:0;height:0;
        border-left:6px solid transparent;
        border-right:6px solid transparent;
        border-top:8px solid ${color};
      "></div>
    </div>
  `;
}

/** Compute the map center from placed sites; falls back to Seoul. */
function computeCenter(placed: ProjectSite[]): { lat: number; lng: number } {
  if (placed.length === 0) return { lat: 37.5665, lng: 126.978 };
  const avgLat = placed.reduce((sum, s) => sum + s.latitude!, 0) / placed.length;
  const avgLng = placed.reduce((sum, s) => sum + s.longitude!, 0) / placed.length;
  return { lat: avgLat, lng: avgLng };
}

export function ProjectMapView({ orgId, projectId, sites, className }: ProjectMapViewProps) {
  const router = useRouter();
  const utils = trpc.useUtils();
  const updateLocation = trpc.site.update.useMutation({
    onSuccess: () => {
      utils.site.list.invalidate({ orgId });
      router.refresh();
    },
  });

  const placedSites = useMemo(
    () => sites.filter((s) => s.latitude != null && s.longitude != null),
    [sites],
  );

  const unplacedSites = useMemo(
    () => sites.filter((s) => s.latitude == null || s.longitude == null),
    [sites],
  );

  const center = useMemo(() => computeCenter(placedSites), [placedSites]);

  const markers: MapMarker[] = useMemo(
    () =>
      placedSites.map((site) => ({
        id: site.id,
        lat: site.latitude!,
        lng: site.longitude!,
        content: buildMarkerContent(site),
        title: site.name,
        onClick: () => {
          router.push(
            `/orgs/${orgId}/projects/${projectId}/sites/${site.id}/floor-plans`,
          );
        },
        draggable: true,
        onDragEnd: (lat, lng) => {
          updateLocation.mutate({ orgId, siteGroupId: site.id, latitude: lat, longitude: lng });
        },
      })),
    [placedSites, orgId, projectId, router, updateLocation],
  );

  return (
    <div className={cn('flex h-full w-full overflow-hidden', className)}>
      {/* Map panel */}
      <div className="relative flex-1">
        {placedSites.length === 0 ? (
          <div className="flex h-full items-center justify-center bg-muted/30 flex-col gap-3 text-muted-foreground">
            <MapPin className="h-12 w-12 opacity-40" aria-hidden />
            <div className="text-center">
              <p className="font-medium">No sites placed on the map</p>
              <p className="text-sm mt-0.5">
                Edit a site and drop a pin to place it here.
              </p>
            </div>
          </div>
        ) : (
          <NaverMap
            center={center}
            zoom={12}
            markers={markers}
            className="h-full w-full"
          />
        )}
      </div>

      {/* Unplaced sidebar */}
      <aside
        className="w-64 border-l bg-background flex flex-col overflow-hidden"
        aria-label="Sites not yet placed on the map"
      >
        <div className="px-4 py-3 border-b">
          <h2 className="text-sm font-semibold">All Sites</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {placedSites.length} placed · {unplacedSites.length} unplaced
          </p>
        </div>

        <div className="flex-1 overflow-y-auto divide-y">
          {/* Placed sites */}
          {placedSites.map((site) => (
            <SiteRow
              key={site.id}
              site={site}
              href={`/orgs/${orgId}/projects/${projectId}/sites/${site.id}/floor-plans`}
              placed
            />
          ))}

          {/* Unplaced sites */}
          {unplacedSites.length > 0 && (
            <>
              <div className="px-4 py-2 bg-muted/40">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Unplaced
                </span>
              </div>
              {unplacedSites.map((site) => (
                <SiteRow
                  key={site.id}
                  site={site}
                  href={`/orgs/${orgId}/projects/${projectId}/sites/${site.id}/floor-plans`}
                  placed={false}
                />
              ))}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

// ─── Side panel row ───────────────────────────────────────────────────────────

interface SiteRowProps {
  site: ProjectSite;
  href: string;
  placed: boolean;
}

function SiteRow({ site, href, placed }: SiteRowProps) {
  const total = site.deviceCount ?? 0;
  const online = site.onlineCount ?? 0;

  return (
    <a
      href={href}
      className="flex items-center gap-2 px-4 py-2.5 hover:bg-accent transition-colors group"
      aria-label={`Navigate to ${site.name} floor plans`}
    >
      <MapPin
        className={cn('h-4 w-4 shrink-0', placed ? 'text-primary' : 'text-muted-foreground/50')}
        aria-hidden
      />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate">{site.name}</div>
        <div className="text-xs text-muted-foreground truncate">
          {placed && site.address ? site.address : placed ? `${site.latitude?.toFixed(4)}, ${site.longitude?.toFixed(4)}` : 'No location set'}
        </div>
      </div>
      <div className="flex flex-col items-end gap-0.5 shrink-0">
        {total > 0 && (
          <Badge
            variant={online > 0 ? 'default' : 'secondary'}
            className="text-[9px] px-1 py-0 h-4"
          >
            {online > 0 ? `${online}/${total}` : `0/${total}`}
          </Badge>
        )}
        <ArrowRight className="h-3 w-3 text-muted-foreground/50 group-hover:text-muted-foreground transition-colors" aria-hidden />
      </div>
    </a>
  );
}
