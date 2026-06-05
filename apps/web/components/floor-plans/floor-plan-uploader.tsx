'use client';

import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/components/ui/use-toast';
import { trpc } from '@/lib/trpc/client';

type FloorPlanKind = 'PLAN' | 'SECTION' | 'ELEVATION' | 'OTHER';

const FLOOR_PLAN_KINDS: { value: FloorPlanKind; label: string }[] = [
  { value: 'PLAN', label: 'Plan' },
  { value: 'SECTION', label: 'Section' },
  { value: 'ELEVATION', label: 'Elevation' },
  { value: 'OTHER', label: 'Other' },
];

const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20 MB
const ACCEPTED_TYPES = ['image/png', 'image/jpeg'] as const;

type AcceptedContentType = (typeof ACCEPTED_TYPES)[number];

interface Props {
  orgId: string;
  siteId: string;
  /** When set, the created floor plan belongs to this building. */
  buildingId?: string;
  onSuccess: (floorPlan: unknown) => void;
}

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

export function FloorPlanUploader({ orgId, siteId, buildingId, onSuccess }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<FloorPlanKind>('PLAN');
  const [file, setFile] = useState<File | null>(null);
  const [isPending, setIsPending] = useState(false);

  const requestUpload = trpc.floorPlan.requestUpload.useMutation();
  const confirmUpload = trpc.floorPlan.confirmUpload.useMutation();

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
      // Step 1: get presigned URL
      const { uploadUrl, objectKey } = await requestUpload.mutateAsync({
        orgId,
        siteId,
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

      const floorPlan = await confirmUpload.mutateAsync({
        orgId,
        siteId,
        name: name.trim() || file.name,
        kind,
        objectKey,
        imageWidth: width,
        imageHeight: height,
        buildingId: buildingId ?? undefined,
      });

      toast({ title: 'Floor plan uploaded successfully.' });
      onSuccess(floorPlan);

      // Reset form
      setName('');
      setKind('PLAN');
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
        <label htmlFor="fp-name" className="text-sm font-medium">
          Name
        </label>
        <Input
          id="fp-name"
          placeholder="Floor plan name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={isPending}
        />
      </div>

      <div className="space-y-1">
        <label htmlFor="fp-kind" className="text-sm font-medium">
          Type
        </label>
        <Select value={kind} onValueChange={(v) => setKind(v as FloorPlanKind)} disabled={isPending}>
          <SelectTrigger id="fp-kind">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FLOOR_PLAN_KINDS.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1">
        <label htmlFor="fp-file" className="text-sm font-medium">
          Image
        </label>
        <Input
          id="fp-file"
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg"
          onChange={handleFileChange}
          disabled={isPending}
        />
      </div>

      <Button type="submit" disabled={isPending || !file}>
        {isPending ? 'Uploading…' : 'Upload'}
      </Button>
    </form>
  );
}
