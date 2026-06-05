'use client';

/**
 * SiteLocationDialog
 *
 * Reusable controlled dialog for setting / updating a site's real-world
 * lat/lng coordinate. Wraps SiteLocationPicker, persists via site.update,
 * and invalidates site.list so callers re-render automatically.
 *
 * Used by:
 *  - SiteLocationButton (site header)
 *  - FloorPlansPage (inline CTA when site has no coordinate)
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
import { Loader2 } from 'lucide-react';

interface SiteLocationDialogProps {
  orgId: string;
  siteId: string;
  initialLocation?: {
    latitude?: number | null;
    longitude?: number | null;
    address?: string | null;
  } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SiteLocationDialog({
  orgId,
  siteId,
  initialLocation,
  open,
  onOpenChange,
}: SiteLocationDialogProps) {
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
      await utils.site.list.invalidate();
      setSaved(true);
      setTimeout(() => {
        setSaved(false);
        onOpenChange(false);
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

  function handleOpenChange(nextOpen: boolean) {
    onOpenChange(nextOpen);
    if (!nextOpen) {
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
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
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
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={updateSite.isPending}
          >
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
  );
}
