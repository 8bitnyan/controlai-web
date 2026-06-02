'use client';

import React, { useCallback, useRef, useState } from 'react';
import { trpc } from '@/lib/trpc/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { FLOOR_PLAN_MAX_BYTES, FLOOR_PLAN_ALLOWED_TYPES, type FloorPlanContentType } from '@controlai-web/shared-types';
import { Upload, Loader2 } from 'lucide-react';

interface FloorPlanUploaderProps {
  orgId: string;
  siteId: string;
  onSuccess?: (floorPlanId: string, name: string) => void;
  onCancel?: () => void;
}

type UploadState =
  | { status: 'idle' }
  | { status: 'selecting' }
  | { status: 'uploading'; progress: number }
  | { status: 'confirming' }
  | { status: 'error'; message: string }
  | { status: 'done' };

function getImageDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

/**
 * Two-step presigned-URL upload widget:
 *  1. User picks a PNG or JPEG file and gives it a name.
 *  2. requestUpload → presigned PUT URL.
 *  3. Browser PUT → S3.
 *  4. confirmUpload → creates FloorPlan row.
 *  5. onSuccess callback.
 */
export function FloorPlanUploader({ orgId, siteId, onSuccess, onCancel }: FloorPlanUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [uploadState, setUploadState] = useState<UploadState>({ status: 'idle' });

  const requestUpload = trpc.floorPlan.requestUpload.useMutation();
  const confirmUpload = trpc.floorPlan.confirmUpload.useMutation();

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    // Validate type
    if (!FLOOR_PLAN_ALLOWED_TYPES.includes(selected.type as FloorPlanContentType)) {
      setUploadState({ status: 'error', message: 'Only PNG and JPG files are supported.' });
      return;
    }

    // Validate size
    if (selected.size > FLOOR_PLAN_MAX_BYTES) {
      setUploadState({ status: 'error', message: `File exceeds the 20 MB limit (${(selected.size / 1024 / 1024).toFixed(1)} MB).` });
      return;
    }

    setFile(selected);
    if (!name) setName(selected.name.replace(/\.[^.]+$/, ''));
    setUploadState({ status: 'selecting' });
  }, [name]);

  const handleUpload = useCallback(async () => {
    if (!file || !name.trim()) return;

    setUploadState({ status: 'uploading', progress: 0 });

    try {
      // Step 1: request presigned URL
      const { uploadUrl, objectKey } = await requestUpload.mutateAsync({
        orgId,
        siteId,
        contentType: file.type as FloorPlanContentType,
        sizeBytes: file.size,
      });

      setUploadState({ status: 'uploading', progress: 50 });

      // Step 2: PUT to S3
      const putRes = await fetch(uploadUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': file.type },
      });

      if (!putRes.ok) {
        throw new Error(`S3 upload failed: ${putRes.status} ${putRes.statusText}`);
      }

      setUploadState({ status: 'confirming' });

      // Step 3: get image dimensions
      const { width: imageWidth, height: imageHeight } = await getImageDimensions(file);

      // Step 4: confirm upload
      const created = await confirmUpload.mutateAsync({
        orgId,
        siteId,
        name: name.trim(),
        kind: 'PLAN',
        objectKey,
        imageWidth,
        imageHeight,
      });

      setUploadState({ status: 'done' });
      onSuccess?.(created.id as string, name.trim());
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Upload failed. Please try again.';
      setUploadState({ status: 'error', message });
    }
  }, [file, name, orgId, siteId, requestUpload, confirmUpload, onSuccess]);

  const isLoading =
    uploadState.status === 'uploading' || uploadState.status === 'confirming';

  return (
    <div className="flex flex-col gap-4">
      {/* Drop zone / file picker */}
      <div
        className={cn(
          'flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 cursor-pointer transition-colors',
          file ? 'border-primary/60 bg-primary/5' : 'border-muted-foreground/25 hover:border-muted-foreground/50',
        )}
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const dropped = e.dataTransfer.files[0];
          if (dropped) {
            // Synthetic change event via DataTransfer
            const dt = new DataTransfer();
            dt.items.add(dropped);
            const syntheticEvent = { target: { files: dt.files } } as React.ChangeEvent<HTMLInputElement>;
            handleFileChange(syntheticEvent);
          }
        }}
        role="button"
        tabIndex={0}
        aria-label="Click or drag to select a floor plan image"
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileInputRef.current?.click()}
      >
        <Upload className="h-8 w-8 text-muted-foreground mb-2" aria-hidden />
        {file ? (
          <div className="text-center">
            <div className="text-sm font-medium text-foreground">{file.name}</div>
            <div className="text-xs text-muted-foreground">
              {(file.size / 1024 / 1024).toFixed(2)} MB
            </div>
          </div>
        ) : (
          <div className="text-center">
            <div className="text-sm text-muted-foreground">
              Click to browse or drag and drop
            </div>
            <div className="text-xs text-muted-foreground/70 mt-0.5">PNG or JPG up to 20 MB</div>
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg"
          className="hidden"
          onChange={handleFileChange}
          aria-label="Floor plan image file"
        />
      </div>

      {/* Floor plan name */}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="fp-name">Floor plan name</Label>
        <Input
          id="fp-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. 1F Plan, B2 Section"
          disabled={isLoading}
          maxLength={256}
        />
      </div>

      {/* Error message */}
      {uploadState.status === 'error' && (
        <p className="text-sm text-destructive" role="alert">
          {uploadState.message}
        </p>
      )}

      {/* Progress indicator */}
      {uploadState.status === 'uploading' && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Uploading… {uploadState.progress}%
        </div>
      )}
      {uploadState.status === 'confirming' && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Finalising…
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2 justify-end">
        {onCancel && (
          <Button variant="outline" onClick={onCancel} disabled={isLoading}>
            Cancel
          </Button>
        )}
        <Button
          onClick={handleUpload}
          disabled={!file || !name.trim() || isLoading}
        >
          {isLoading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin mr-1.5" aria-hidden />
              Uploading…
            </>
          ) : (
            'Upload'
          )}
        </Button>
      </div>
    </div>
  );
}
