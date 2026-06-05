import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NodeDetailDialog } from '../node-detail-dialog';
import { toast } from 'sonner';

// ── shared mock state ─────────────────────────────────────────────────────────

const unbindNodeMutate = vi.fn();
const invalidateDeviceList = vi.fn();
const invalidateListClaimCandidates = vi.fn();
const invalidateListForSiteGroup = vi.fn();

// Capture onSuccess/onError callbacks from useMutation calls
let capturedOnSuccess: (() => void) | undefined;
let capturedOnError: ((err: Error) => void) | undefined;

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    useUtils: () => ({
      device: { list: { invalidate: invalidateDeviceList } },
      incomingDevice: {
        listClaimCandidates: { invalidate: invalidateListClaimCandidates },
        listForSiteGroup: { invalidate: invalidateListForSiteGroup },
      },
    }),
    incomingDevice: {
      listClaimCandidates: {
        useQuery: () => ({ data: [], isLoading: false }),
      },
      unbindNode: {
        useMutation: (callbacks: { onSuccess: () => void; onError: (err: Error) => void }) => {
          capturedOnSuccess = callbacks.onSuccess;
          capturedOnError = callbacks.onError;
          return { mutate: unbindNodeMutate, isPending: false };
        },
      },
      resetOrphanedBinding: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
      bindCandidateToNode: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
    },
  },
}));

vi.mock('@/stores/canvas-store', () => ({
  useCanvasStore: (sel: (s: unknown) => unknown) =>
    sel({ createNodesFromPayload: vi.fn() }),
}));

vi.mock('@/lib/board-cli/use-reprovision', () => ({
  useReprovision: () => ({
    state: { step: 'IDLE', completedSteps: [], consoleLines: [], chunkProgress: null, failure: null },
    start: vi.fn(),
    retry: vi.fn(),
    cancel: vi.fn(),
  }),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// ── helpers ───────────────────────────────────────────────────────────────────

const MANIFEST = {
  id: 'test-device',
  displayName: 'Test Device',
  category: 'sensor',
  ports: [],
};

const DATA = { config: {} };

function renderDialog(registrationState: string) {
  const onClose = vi.fn();
  render(
    <NodeDetailDialog
      open
      onClose={onClose}
      nodeId="node-1"
      manifest={MANIFEST}
      data={DATA}
      device={{ deviceKey: 'dev-key-1', realUuid: registrationState === 'REGISTERED' ? 'HW-1' : null, registrationState }}
      identity={registrationState === 'REGISTERED' ? 'HW-1' : null}
      onEditConfig={vi.fn()}
      orgId="org-1"
      siteGroupId="sg-1"
      deviceKey="dev-key-1"
      nodePosition={{ x: 0, y: 0 }}
    />,
  );
  return { onClose };
}

// ── tests ──────────────────────────────────────────────────────────────────────

describe('NodeDetailDialog — UnregisterSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedOnSuccess = undefined;
    capturedOnError = undefined;
  });

  it('renders unregister section for a REGISTERED device', () => {
    renderDialog('REGISTERED');
    expect(screen.getByTestId('unregister-section')).toBeInTheDocument();
    expect(screen.getByTestId('unregister-button')).toBeInTheDocument();
    // Confirm Korean copy is present
    expect(screen.getByText(/디바이스 등록 해제/i)).toBeInTheDocument();
    expect(screen.getByTestId('unregister-button')).toHaveTextContent('등록 해제');
  });

  it('does NOT render unregister section for an UNREGISTERED device', () => {
    renderDialog('UNREGISTERED');
    expect(screen.queryByTestId('unregister-section')).not.toBeInTheDocument();
  });

  it('does NOT render unregister section for an ORPHANED device', () => {
    renderDialog('ORPHANED');
    expect(screen.queryByTestId('unregister-section')).not.toBeInTheDocument();
  });

  it('clicking the unregister button calls unbindNode.mutate with correct input', () => {
    renderDialog('REGISTERED');
    fireEvent.click(screen.getByTestId('unregister-button'));
    expect(unbindNodeMutate).toHaveBeenCalledWith({
      orgId: 'org-1',
      siteGroupId: 'sg-1',
      deviceKey: 'dev-key-1',
    });
  });

  it('on success: invalidates device.list, listClaimCandidates, listForSiteGroup and calls onClose', () => {
    const { onClose } = renderDialog('REGISTERED');
    // Trigger the onSuccess callback captured from useMutation
    expect(capturedOnSuccess).toBeDefined();
    capturedOnSuccess!();
    expect(invalidateDeviceList).toHaveBeenCalledWith({ orgId: 'org-1', siteGroupId: 'sg-1' });
    expect(invalidateListClaimCandidates).toHaveBeenCalledWith({ orgId: 'org-1', siteGroupId: 'sg-1' });
    expect(invalidateListForSiteGroup).toHaveBeenCalledWith({ orgId: 'org-1', siteGroupId: 'sg-1' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('on error: shows error toast and does not close dialog', () => {
    const { onClose } = renderDialog('REGISTERED');
    expect(capturedOnError).toBeDefined();
    capturedOnError!(new Error('서버 오류'));
    expect(toast.error).toHaveBeenCalledWith('등록 해제 실패', expect.objectContaining({ description: '서버 오류' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('claim section does NOT render for REGISTERED device', () => {
    renderDialog('REGISTERED');
    expect(screen.queryByTestId('claim-section')).not.toBeInTheDocument();
  });

  it('orphan section does NOT render for REGISTERED device', () => {
    renderDialog('REGISTERED');
    expect(screen.queryByTestId('orphan-section')).not.toBeInTheDocument();
  });
});
