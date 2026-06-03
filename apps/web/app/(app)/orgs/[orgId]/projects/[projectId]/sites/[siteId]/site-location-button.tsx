'use client';

/**
 * SiteLocationButton
 *
 * Renders a small "Edit Location" button in the site header.
 * Clicking opens a dialog with the Naver map location picker.
 * Saves to site.update on confirm.
 *
 * Wrapped in NaverMapsProvider so the SDK only loads when this surface is rendered.
 */

import React, { useState } from 'react';
import { trpc } from '@/lib/trpc/client';
import { NaverMapsProvider } from '@/components/providers/navermaps-provider';
import { SiteLocationPicker, type LocationValue } from '@/components/sites/site-location-picker';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { MapPin, Loader2 } from 'lucide-react';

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
  const [location, setLocation] = useState<LocationValue | null>(
    initialLocation?.latitude != null && initialLocation?.longitude != null
      ? {
          latitude: initialLocation.latitude,
          longitude: initialLocation.longitude,
          address: initialLocation.address ?? null,
        }
      : null,
  );
  const [saved, setSaved] = useState(false);

  const utils = trpc.useUtils();
  const updateSite = trpc.site.update.useMutation({
    onSuccess: async () => {
      // Invalidate all site lists (projectId unknown at this scope)
      await utils.site.list.invalidate();
      setSaved(true);
      setTimeout(() => {
        setSaved(false);
        setOpen(false);
      }, 800);
    },
  });

  async function handleSave() {
    await updateSite.mutateAsync({
      orgId,
      siteGroupId: siteId,
      latitude: location?.latitude ?? null,
      longitude: location?.longitude ?? null,
      address: location?.address ?? null,
    });
  }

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

      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) {
            // Reset to saved state on cancel
            setLocation(
              initialLocation?.latitude != null && initialLocation?.longitude != null
                ? {
                    latitude: initialLocation.latitude,
                    longitude: initialLocation.longitude,
                    address: initialLocation.address ?? null,
                  }
                : null,
            );
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Site Location</DialogTitle>
            <DialogDescription>
              Click on the map to pin this site&apos;s real-world location.
            </DialogDescription>
          </DialogHeader>

          <NaverMapsProvider>
            <SiteLocationPicker
              value={location}
              onChange={setLocation}
              className="h-56"
            />
          </NaverMapsProvider>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={updateSite.isPending}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={updateSite.isPending}>
              {updateSite.isPending ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Saving…</>
              ) : saved ? (
                'Saved!'
              ) : (
                'Save location'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
