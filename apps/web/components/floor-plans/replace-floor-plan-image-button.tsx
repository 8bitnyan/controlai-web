'use client';

import React, { useRef, useState } from 'react';
import { ImageIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/use-toast';
import { trpc } from '@/lib/trpc/client';

const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20 MB
const ACCEPTED_TYPES = ['image/png', 'image/jpeg'] as const;

type AcceptedContentType = (typeof ACCEPTED_TYPES)[number];

function readImageDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to read image dimensions'));
    };
    img.src = objectUrl;
  });
}

interface Props {
  orgId: string;
  siteId: string;
  floorPlanId: string;
  floorPlanName: string;
}

export function ReplaceFloorPlanImageButton({ orgId, siteId, floorPlanId, floorPlanName }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [isPending, setIsPending] = useState(false);

  const utils = trpc.useUtils();
  const requestUpload = trpc.floorPlan.requestUpload.useMutation();
  const replaceImage = trpc.floorPlan.replaceImage.useMutation();

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0] ?? null;
    if (!selected) return;

    if (!(ACCEPTED_TYPES as readonly string[]).includes(selected.type)) {
      toast({
        variant: 'destructive',
        title: 'Unsupported file type',
        description: 'Only PNG and JPEG images are accepted.',
      });
      e.target.value = '';
      return;
    }

    if (selected.size > MAX_FILE_SIZE) {
      toast({
        variant: 'destructive',
        title: 'File too large',
        description: 'Maximum file size is 20 MB.',
      });
      e.target.value = '';
      return;
    }

    setFile(selected);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file || isPending) return;

    setIsPending(true);
    try {
      const { uploadUrl, objectKey } = await requestUpload.mutateAsync({
        orgId,
        siteId,
        contentType: file.type as AcceptedContentType,
        sizeBytes: file.size,
      });

      const putResponse = await fetch(uploadUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': file.type },
      });
      if (!putResponse.ok) {
        throw new Error(`Upload failed: ${putResponse.status}`);
      }

      const { width, height } = await readImageDimensions(file);

      await replaceImage.mutateAsync({
        orgId,
        floorPlanId,
        objectKey,
        imageWidth: width,
        imageHeight: height,
      });

      await utils.floorPlan.list.invalidate({ orgId, siteId });

      toast({ title: 'Floor plan image replaced successfully.' });
      setDialogOpen(false);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
      toast({ variant: 'destructive', title: 'Replace failed', description: message });
    } finally {
      setIsPending(false);
    }
  }

  function handleOpenChange(open: boolean) {
    if (!open) {
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
    setDialogOpen(open);
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7 bg-background/80 backdrop-blur-sm border border-border/50 shadow-sm hover:bg-background"
        aria-label={`Replace image for ${floorPlanName}`}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setDialogOpen(true);
        }}
      >
        <ImageIcon className="h-3.5 w-3.5" />
      </Button>

      <Dialog open={dialogOpen} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Replace Image</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Choose a new PNG or JPEG image (max 20 MB) to replace the current floor plan image
              for <span className="font-medium text-foreground">{floorPlanName}</span>.
            </p>
            <div className="space-y-1">
              <label htmlFor="replace-fp-file" className="text-sm font-medium">
                New image
              </label>
              <Input
                id="replace-fp-file"
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg"
                onChange={handleFileChange}
                disabled={isPending}
              />
            </div>
            <Button type="submit" disabled={isPending || !file} className="w-full">
              {isPending ? 'Replacing…' : 'Replace Image'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
