'use client';

import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { trpc } from '@/lib/trpc/client';

interface Props {
  orgId: string;
  siteId: string;
  buildingId: string;
  buildingName: string;
}

export function DeleteBuildingButton({ orgId, siteId, buildingId, buildingName }: Props) {
  const utils = trpc.useUtils();
  const { mutate, isPending } = trpc.building.delete.useMutation({
    onSuccess: () => {
      utils.building.list.invalidate({ orgId, siteId });
      toast({ title: `Building "${buildingName}" deleted.` });
    },
    onError: (err) => {
      toast({
        variant: 'destructive',
        title: 'Delete failed',
        description: err.message,
      });
    },
  });

  function handleClick(e: React.MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (
      !window.confirm(
        `Delete building "${buildingName}"? Its floor plans will also be affected. This cannot be undone.`,
      )
    )
      return;
    mutate({ orgId, buildingId });
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-7 w-7 bg-background/80 backdrop-blur-sm border border-border/50 shadow-sm hover:bg-background text-destructive hover:text-destructive"
      aria-label={`Delete ${buildingName}`}
      disabled={isPending}
      onClick={handleClick}
    >
      <Trash2 className="h-3.5 w-3.5" />
    </Button>
  );
}
