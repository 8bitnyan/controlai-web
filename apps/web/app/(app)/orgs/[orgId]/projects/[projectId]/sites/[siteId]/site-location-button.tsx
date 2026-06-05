'use client';

/**
 * SiteLocationButton
 *
 * Renders a small "Edit Location" button in the site header.
 * Clicking opens the SiteLocationDialog (shared with the floor-plans page).
 */

import React, { useState } from 'react';
import { SiteLocationDialog } from '@/components/sites/site-location-dialog';
import { MapPin } from 'lucide-react';

interface SiteLocationButtonProps {
  orgId: string;
  siteId: string;
  initialLocation?: {
    latitude?: number | null;
    longitude?: number | null;
    address?: string | null;
  } | null;
}

export function SiteLocationButton({ orgId, siteId, initialLocation }: SiteLocationButtonProps) {
  const [open, setOpen] = useState(false);

  const hasLocation = initialLocation?.latitude != null && initialLocation?.longitude != null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors rounded px-1.5 py-0.5 hover:bg-accent"
        aria-label="Edit site location"
        title="Edit site location"
      >
        <MapPin className={hasLocation ? 'h-3 w-3 text-primary' : 'h-3 w-3'} aria-hidden />
        {hasLocation ? (
          <span className="flex flex-col items-start leading-tight">
            {initialLocation!.address && (
              <span className="text-foreground font-medium truncate max-w-[240px]">
                {initialLocation!.address}
              </span>
            )}
            <span className="font-mono text-muted-foreground">
              {initialLocation!.latitude!.toFixed(4)}, {initialLocation!.longitude!.toFixed(4)}
            </span>
          </span>
        ) : (
          'Set location'
        )}
      </button>

      <SiteLocationDialog
        orgId={orgId}
        siteId={siteId}
        initialLocation={initialLocation}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}
