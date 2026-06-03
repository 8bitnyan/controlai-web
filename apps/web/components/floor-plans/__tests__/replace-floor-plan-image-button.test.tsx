import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

// ─── Hoisted mock function refs ───────────────────────────────────────────────
const { requestUploadMutateAsync, replaceImageMutateAsync, invalidateList, toastMock } =
  vi.hoisted(() => ({
    requestUploadMutateAsync: vi.fn(),
    replaceImageMutateAsync: vi.fn(),
    invalidateList: vi.fn(),
    toastMock: vi.fn(),
  }));

// ─── trpc mock ───────────────────────────────────────────────────────────────
vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    floorPlan: {
      requestUpload: {
        useMutation: () => ({ mutateAsync: requestUploadMutateAsync }),
      },
      replaceImage: {
        useMutation: () => ({ mutateAsync: replaceImageMutateAsync }),
      },
      list: {
        invalidate: invalidateList,
      },
    },
    useUtils: () => ({
      floorPlan: {
        list: { invalidate: invalidateList },
      },
    }),
  },
}));

// ─── toast mock ───────────────────────────────────────────────────────────────
vi.mock('@/components/ui/use-toast', () => ({ toast: toastMock }));

// ─── UI component stubs ───────────────────────────────────────────────────────
vi.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));

vi.mock('@/components/ui/input', () => ({
  Input: React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
    (props, ref) => <input ref={ref} {...props} />,
  ),
}));

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({
    open,
    children,
  }: {
    open: boolean;
    onOpenChange?: (v: boolean) => void;
    children: React.ReactNode;
  }) => (open ? <div data-testid="dialog">{children}</div> : null),
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
}));

vi.mock('lucide-react', () => ({
  ImageIcon: () => <svg data-testid="image-icon" />,
}));

// ─── global fetch mock ────────────────────────────────────────────────────────
const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

// ─── Image + URL stubs ────────────────────────────────────────────────────────
Object.defineProperty(global.Image.prototype, 'src', {
  set() {
    setTimeout(() => {
      Object.defineProperty(this, 'naturalWidth', { value: 1024, configurable: true });
      Object.defineProperty(this, 'naturalHeight', { value: 768, configurable: true });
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
import { ReplaceFloorPlanImageButton } from '../replace-floor-plan-image-button';

// ─── Helpers ──────────────────────────────────────────────────────────────────
function makePngFile(sizeBytes = 1024) {
  return new File(['x'.repeat(sizeBytes)], 'floorplan.png', { type: 'image/png' });
}

const DEFAULT_PROPS = {
  orgId: 'org1',
  siteId: 'site1',
  floorPlanId: 'fp1',
  floorPlanName: 'Ground Floor',
};

function renderButton(props = DEFAULT_PROPS) {
  return render(<ReplaceFloorPlanImageButton {...props} />);
}

function openDialog() {
  fireEvent.click(screen.getByRole('button', { name: /replace image for ground floor/i }));
}

// ─── Tests ────────────────────────────────────────────────────────────────────
describe('ReplaceFloorPlanImageButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requestUploadMutateAsync.mockResolvedValue({
      uploadUrl: 'https://s3.example.com/presigned',
      objectKey: 'uploads/staging/orgs/org1/sites/site1/uuid.png',
      expiresInSeconds: 300,
    });
    replaceImageMutateAsync.mockResolvedValue({ id: 'fp1' });
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    invalidateList.mockResolvedValue(undefined);
  });

  it('renders the trigger icon button', () => {
    renderButton();
    expect(screen.getByRole('button', { name: /replace image for ground floor/i })).toBeDefined();
  });

  it('opens dialog on trigger click', () => {
    renderButton();
    openDialog();
    expect(screen.getByTestId('dialog')).toBeDefined();
    expect(screen.getByLabelText('New image')).toBeDefined();
  });

  it('happy path: calls requestUpload → fetch PUT → replaceImage with correct args → invalidates list → success toast', async () => {
    renderButton();
    openDialog();

    const file = makePngFile();
    const fileInput = screen.getByLabelText('New image') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    fireEvent.click(screen.getByRole('button', { name: 'Replace Image' }));

    await waitFor(() => expect(replaceImageMutateAsync).toHaveBeenCalled());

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

    expect(replaceImageMutateAsync).toHaveBeenCalledWith({
      orgId: 'org1',
      floorPlanId: 'fp1',
      objectKey: 'uploads/staging/orgs/org1/sites/site1/uuid.png',
      imageWidth: 1024,
      imageHeight: 768,
    });

    expect(invalidateList).toHaveBeenCalledWith({ orgId: 'org1', siteId: 'site1' });

    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Floor plan image replaced successfully.' }),
    );
  });

  it('rejects oversized file without calling any mutation', () => {
    renderButton();
    openDialog();

    const bigFile = makePngFile(21 * 1024 * 1024);
    const fileInput = screen.getByLabelText('New image') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [bigFile] } });

    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'destructive', title: 'File too large' }),
    );
    expect(requestUploadMutateAsync).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(replaceImageMutateAsync).not.toHaveBeenCalled();
  });

  it('rejects unsupported file type without calling any mutation', () => {
    renderButton();
    openDialog();

    const gifFile = new File(['gif'], 'diagram.gif', { type: 'image/gif' });
    const fileInput = screen.getByLabelText('New image') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [gifFile] } });

    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'destructive', title: 'Unsupported file type' }),
    );
    expect(requestUploadMutateAsync).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(replaceImageMutateAsync).not.toHaveBeenCalled();
  });

  it('shows destructive toast when S3 PUT fails and does not call replaceImage', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403 });

    renderButton();
    openDialog();

    const file = makePngFile();
    fireEvent.change(screen.getByLabelText('New image'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace Image' }));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'destructive', title: 'Replace failed' }),
      ),
    );

    expect(replaceImageMutateAsync).not.toHaveBeenCalled();
  });

  it('accepts jpeg files and passes correct content-type', async () => {
    renderButton();
    openDialog();

    const jpegFile = new File(['x'.repeat(1024)], 'photo.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('New image'), { target: { files: [jpegFile] } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace Image' }));

    await waitFor(() => expect(replaceImageMutateAsync).toHaveBeenCalled());

    expect(requestUploadMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ contentType: 'image/jpeg' }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ headers: { 'Content-Type': 'image/jpeg' } }),
    );
  });
});
