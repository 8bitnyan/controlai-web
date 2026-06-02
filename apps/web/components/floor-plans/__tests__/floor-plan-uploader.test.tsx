import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

// ─── Hoisted mock function refs ───────────────────────────────────────────────
// Must use vi.hoisted because vi.mock factories are hoisted above all module
// scope — variables would be in the TDZ otherwise.
const { requestUploadMutateAsync, confirmUploadMutateAsync, toastMock } =
  vi.hoisted(() => ({
    requestUploadMutateAsync: vi.fn(),
    confirmUploadMutateAsync: vi.fn(),
    toastMock: vi.fn(),
  }));

// ─── trpc mock ───────────────────────────────────────────────────────────────
vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    floorPlan: {
      requestUpload: {
        useMutation: () => ({
          mutateAsync: requestUploadMutateAsync,
          isPending: false,
        }),
      },
      confirmUpload: {
        useMutation: () => ({
          mutateAsync: confirmUploadMutateAsync,
          isPending: false,
        }),
      },
    },
  },
}));

// ─── toast mock ───────────────────────────────────────────────────────────────
vi.mock('@/components/ui/use-toast', () => ({ toast: toastMock }));

// ─── UI component stubs ───────────────────────────────────────────────────────
vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));

vi.mock('@/components/ui/input', () => ({
  Input: React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
    (props, ref) => <input ref={ref} {...props} />,
  ),
}));

vi.mock('@/components/ui/select', () => ({
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children: React.ReactNode;
    value?: string;
    onValueChange?: (v: string) => void;
  }) => (
    <select
      value={value}
      onChange={(e) => onValueChange?.(e.target.value)}
      data-testid="kind-select"
    >
      {children}
    </select>
  ),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({
    children,
    value,
  }: {
    children: React.ReactNode;
    value: string;
  }) => <option value={value}>{children}</option>,
}));

// ─── global fetch mock ────────────────────────────────────────────────────────
const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

// ─── Image + URL stubs ────────────────────────────────────────────────────────
Object.defineProperty(global.Image.prototype, 'src', {
  set() {
    setTimeout(() => {
      Object.defineProperty(this, 'naturalWidth', { value: 800, configurable: true });
      Object.defineProperty(this, 'naturalHeight', { value: 600, configurable: true });
      this.onload?.();
    }, 0);
  },
  configurable: true,
});

vi.stubGlobal('URL', {
  createObjectURL: vi.fn(() => 'blob:mock-url'),
  revokeObjectURL: vi.fn(),
});

// ─── Component import (after mocks) ──────────────────────────────────────────
import { FloorPlanUploader } from '../floor-plan-uploader';

// ─── Helpers ──────────────────────────────────────────────────────────────────
function makePngFile(sizeBytes = 1024) {
  return new File(['x'.repeat(sizeBytes)], 'test.png', { type: 'image/png' });
}

function renderUploader(onSuccess = vi.fn()) {
  return { onSuccess, ...render(<FloorPlanUploader orgId="org1" siteId="site1" onSuccess={onSuccess} />) };
}

// ─── Tests ────────────────────────────────────────────────────────────────────
describe('FloorPlanUploader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requestUploadMutateAsync.mockResolvedValue({
      uploadUrl: 'https://s3.example.com/presigned',
      objectKey: 'uploads/staging/orgs/org1/sites/site1/uuid.png',
      expiresInSeconds: 300,
    });
    confirmUploadMutateAsync.mockResolvedValue({ id: 'fp1', name: 'test.png' });
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
  });

  it('happy path: calls requestUpload → fetch PUT → confirmUpload → onSuccess in order', async () => {
    const { onSuccess } = renderUploader();

    const file = makePngFile();
    const fileInput = screen.getByLabelText('Image') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    fireEvent.click(screen.getByRole('button', { name: /upload/i }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());

    expect(requestUploadMutateAsync).toHaveBeenCalledWith({
      orgId: 'org1',
      siteId: 'site1',
      contentType: 'image/png',
      sizeBytes: file.size,
    });

    expect(fetchMock).toHaveBeenCalledWith('https://s3.example.com/presigned', {
      method: 'PUT',
      body: file,
      headers: { 'Content-Type': 'image/png' },
    });

    expect(confirmUploadMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: 'org1',
        siteId: 'site1',
        objectKey: 'uploads/staging/orgs/org1/sites/site1/uuid.png',
        imageWidth: 800,
        imageHeight: 600,
      }),
    );

    expect(onSuccess).toHaveBeenCalledWith({ id: 'fp1', name: 'test.png' });
  });

  it('rejects oversized file without calling any mutation', () => {
    renderUploader();

    const bigFile = makePngFile(21 * 1024 * 1024);
    const fileInput = screen.getByLabelText('Image') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [bigFile] } });

    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'destructive', title: 'File too large' }),
    );
    expect(requestUploadMutateAsync).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects unsupported file type without calling any mutation', () => {
    renderUploader();

    const gifFile = new File(['gif'], 'test.gif', { type: 'image/gif' });
    const fileInput = screen.getByLabelText('Image') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [gifFile] } });

    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'destructive', title: 'Unsupported file type' }),
    );
    expect(requestUploadMutateAsync).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows error toast when the S3 PUT request fails', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403 });

    renderUploader();

    const file = makePngFile();
    const fileInput = screen.getByLabelText('Image') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    fireEvent.click(screen.getByRole('button', { name: /upload/i }));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'destructive', title: 'Upload failed' }),
      ),
    );

    expect(confirmUploadMutateAsync).not.toHaveBeenCalled();
  });

  it('accepts jpeg files and passes correct content-type', async () => {
    const { onSuccess } = renderUploader();

    const jpegFile = new File(['x'.repeat(1024)], 'photo.jpg', { type: 'image/jpeg' });
    const fileInput = screen.getByLabelText('Image') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [jpegFile] } });

    fireEvent.click(screen.getByRole('button', { name: /upload/i }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());

    expect(requestUploadMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ contentType: 'image/jpeg' }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ headers: { 'Content-Type': 'image/jpeg' } }),
    );
  });
});
