'use client';

/**
 * AddPlanMenu
 *
 * Dropdown button offering "Add Building" and "Add Plan". 
 * - "Add Building" → opens a name-only dialog → calls building.create.
 * - "Add Plan" → opens the existing FloorPlanUploader (standalone, no buildingId).
 */

import React, { useState } from 'react';
import { Building2, ChevronDown, Map } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/use-toast';
import { trpc } from '@/lib/trpc/client';
import { FloorPlanUploader } from '@/components/floor-plans/floor-plan-uploader';

interface AddPlanMenuProps {
  orgId: string;
  siteId: string;
  onBuildingCreated: () => void;
  onPlanCreated: () => void;
}

export function AddPlanMenu({
  orgId,
  siteId,
  onBuildingCreated,
  onPlanCreated,
}: AddPlanMenuProps) {
  const [buildingDialogOpen, setBuildingDialogOpen] = useState(false);
  const [planDialogOpen, setPlanDialogOpen] = useState(false);
  const [buildingName, setBuildingName] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const createBuilding = trpc.building.create.useMutation();

  async function handleCreateBuilding(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = buildingName.trim();
    if (!name || isCreating) return;

    setIsCreating(true);
    try {
      await createBuilding.mutateAsync({ orgId, siteId, name });
      toast({ title: 'Building created.' });
      setBuildingDialogOpen(false);
      setBuildingName('');
      onBuildingCreated();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
      toast({ variant: 'destructive', title: 'Failed to create building', description: message });
    } finally {
      setIsCreating(false);
    }
  }

  function handlePlanSuccess() {
    setPlanDialogOpen(false);
    onPlanCreated();
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" aria-label="Add building or plan">
            Add
            <ChevronDown className="h-4 w-4 ml-1" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem
            onClick={() => setBuildingDialogOpen(true)}
            className="cursor-pointer gap-2"
          >
            <Building2 className="h-4 w-4 text-muted-foreground" aria-hidden />
            Add Building
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setPlanDialogOpen(true)}
            className="cursor-pointer gap-2"
          >
            <Map className="h-4 w-4 text-muted-foreground" aria-hidden />
            Add Plan
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Add Building dialog — name only */}
      <Dialog
        open={buildingDialogOpen}
        onOpenChange={(open) => {
          if (!open) setBuildingName('');
          setBuildingDialogOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Add Building</DialogTitle>
            <DialogDescription>
              Give this building a name. You can upload its image and pin floors on the next page.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateBuilding} className="space-y-4">
            <div className="space-y-1">
              <label htmlFor="building-name" className="text-sm font-medium">
                Name
              </label>
              <Input
                id="building-name"
                placeholder="e.g. Building A"
                value={buildingName}
                onChange={(e) => setBuildingName(e.target.value)}
                disabled={isCreating}
                autoFocus
              />
            </div>
            <div className="flex gap-2 justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBuildingDialogOpen(false)}
                disabled={isCreating}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isCreating || !buildingName.trim()}>
                {isCreating ? 'Creating…' : 'Create Building'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Plan dialog — standalone floor plan */}
      <Dialog open={planDialogOpen} onOpenChange={setPlanDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Plan</DialogTitle>
            <DialogDescription>
              Upload a standalone floor plan for this site.
            </DialogDescription>
          </DialogHeader>
          <FloorPlanUploader orgId={orgId} siteId={siteId} onSuccess={handlePlanSuccess} />
        </DialogContent>
      </Dialog>
    </>
  );
}
