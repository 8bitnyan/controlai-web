'use client';

/**
 * BuildingUploader
 *
 * 3-step building-image upload flow (request presigned URL → PUT to S3 →
 * confirmUpload). Mirrors FloorPlanUploader.
 */

import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/use-toast';
import { trpc } from '@/lib/trpc/client';

const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20 MB
const ACCEPTED_TYPES = ['image/png', 'image/jpeg'] as const;

type AcceptedContentType = (typeof ACCEPTED_TYPES)[number];

export function readImageDimensions(file: File): Promise<{ width: number; height: number }> {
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
  buildingId: string;
  onSuccess: () => void;
}

export function BuildingUploader({ orgId, buildingId, onSuccess }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [isPending, setIsPending] = useState(false);

  const requestUpload = trpc.building.requestUpload.useMutation();
  const confirmUpload = trpc.building.confirmUpload.useMutation();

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
      // Step 1: presigned URL
      const { uploadUrl, objectKey } = await requestUpload.mutateAsync({
        orgId,
        buildingId,
        contentType: file.type as AcceptedContentType,
        sizeBytes: file.size,
      });

      // Step 2: PUT directly to S3
      const putResponse = await fetch(uploadUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': file.type },
      });
      if (!putResponse.ok) {
        throw new Error(`Upload failed: ${putResponse.status}`);
      }

      // Step 3: read dimensions then confirm
      const { width, height } = await readImageDimensions(file);
      await confirmUpload.mutateAsync({
        orgId,
        buildingId,
        objectKey,
        imageWidth: width,
        imageHeight: height,
      });

      toast({ title: 'Building image uploaded successfully.' });
      onSuccess();

      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
      toast({ variant: 'destructive', title: 'Upload failed', description: message });
    } finally {
      setIsPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1">
        <label htmlFor="building-image-file" className="text-sm font-medium">
          Building Image
        </label>
        <p className="text-xs text-muted-foreground">
          Upload a PNG or JPEG (max 20 MB). Floors will be pinned onto this image.
        </p>
        <Input
          id="building-image-file"
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg"
          onChange={handleFileChange}
          disabled={isPending}
        />
      </div>

      <Button type="submit" disabled={isPending || !file} className="w-full">
        {isPending ? 'Uploading…' : 'Upload Image'}
      </Button>
    </form>
  );
}
