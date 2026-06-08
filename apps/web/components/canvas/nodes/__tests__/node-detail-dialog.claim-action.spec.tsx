import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NodeDetailDialog } from '../node-detail-dialog';

// ── Hoisted mutable state so vi.mock factories can close over it ───────────────
const { mocks, store } = vi.hoisted(() => {
  const store = {
    orgListData: [{ orgId: 'org-1', org: { isSystemAdmin: true } }] as any[],
    candidatesData: [] as any[],
  };
  return {
    mocks: {
      routerPush: vi.fn(),
      inferMutateAsync: vi.fn(),
      toastSuccess: vi.fn(),
      toastError: vi.fn(),
    },
    store,
  };
});

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.routerPush }) }));

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    useUtils: () => ({
      device: { list: { invalidate: vi.fn().mockResolvedValue(undefined) } },
      incomingDevice: {
        listClaimCandidates: { invalidate: vi.fn().mockResolvedValue(undefined) },
        listForSiteGroup: { invalidate: vi.fn().mockResolvedValue(undefined) },
      },
    }),
    org: { list: { useQuery: () => ({ data: store.orgListData }) } },
    incomingDevice: {
      listClaimCandidates: {
        useQuery: () => ({ data: store.candidatesData, isLoading: false }),
      },
      bindCandidateToNode: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      resetOrphanedBinding: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    },
    deviceType: {
      inferFromSignal: { useMutation: () => ({ mutateAsync: mocks.inferMutateAsync, isPending: false }) },
    },
  },
}));

vi.mock('@/stores/canvas-store', () => ({
  useCanvasStore: (sel: any) => sel({ createNodesFromPayload: vi.fn() }),
}));

vi.mock('@/lib/board-cli/use-reprovision', () => ({
  useReprovision: () => ({
    state: { step: 'IDLE', completedSteps: [], consoleLines: [], failure: null, chunkProgress: null },
    start: vi.fn(),
    retry: vi.fn(),
    cancel: vi.fn(),
  }),
}));

vi.mock('sonner', () => ({
  toast: {
    success: (...args: any[]) => mocks.toastSuccess(...args),
    error: (...args: any[]) => mocks.toastError(...args),
    info: vi.fn(),
  },
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

const baseManifest = {
  id: 'test-sensor',
  displayName: 'Test Sensor',
  category: 'sensor',
  ports: [],
};

const baseProps = {
  open: true,
  onClose: vi.fn(),
  nodeId: 'node-1',
  manifest: baseManifest,
  data: { deviceTypeId: 'test-sensor' } as any,
  device: { deviceKey: 'dk-1', registrationState: 'UNREGISTERED' as const } as any,
  identity: null,
  onEditConfig: vi.fn(),
  orgId: 'org-1',
  siteGroupId: 'sg-1',
  deviceKey: 'dk-1',
  nodePosition: { x: 0, y: 0 },
};

const unknownCandidate = {
  hwid: 'hwid-unknown-001',
  source: 'org-discovered' as const,
  firmwareTypeCode: 'UNKNOWN_SENSOR_V1',
  resolvedDeviceTypeId: null,
  lastSeenAt: null,
  hasPayload: false,
};

const knownCandidate = {
  hwid: 'hwid-known-001',
  source: 'org-discovered' as const,
  firmwareTypeCode: 'KNOWN_SENSOR_V1',
  resolvedDeviceTypeId: 'registered-dt-1',
  lastSeenAt: null,
  hasPayload: false,
};

const noFwCandidate = {
  hwid: 'hwid-nofw-001',
  source: 'org-discovered' as const,
  firmwareTypeCode: undefined,
  resolvedDeviceTypeId: null,
  lastSeenAt: null,
  hasPayload: false,
};

const inferredPrefill = {
  id: 'auto-unknown-sensor',
  displayName: 'Unknown Sensor',
  manufacturer: 'UNKNOWN',
  model: 'SENSOR',
  category: 'sensor',
  firmwareTypeIds: ['UNKNOWN_SENSOR'],
  ports: [],
  visual: { iconRef: 'gauge', accentColor: '#2563eb' },
  registrationHints: { autoMatchSignature: 'UNKNOWN_SENSOR', expectedChildTypeIds: [] },
  constraints: { minIntervalMs: 100 },
  datasheet: { certifications: [] },
  firmwareSigHash: 'abcd1234abcd1234',
  source: 'DRAFT',
};

beforeEach(() => {
  mocks.routerPush.mockReset();
  mocks.inferMutateAsync.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  store.orgListData = [{ orgId: 'org-1', org: { isSystemAdmin: true } }];
  store.candidatesData = [];
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('NodeDetailDialog — Create device-type from signal action', () => {
  it('shows action button when isSystemAdmin && firmwareTypeCode && resolvedDeviceTypeId == null', () => {
    store.candidatesData = [unknownCandidate];
    render(<NodeDetailDialog {...baseProps} />);
    expect(screen.getByTestId('infer-device-type-button')).toBeInTheDocument();
  });

  it('hides action button when resolvedDeviceTypeId is set (known firmware)', () => {
    store.candidatesData = [knownCandidate];
    render(<NodeDetailDialog {...baseProps} />);
    expect(screen.queryByTestId('infer-device-type-button')).not.toBeInTheDocument();
  });

  it('hides action button when isSystemAdmin is false', () => {
    store.orgListData = [{ orgId: 'org-1', org: { isSystemAdmin: false } }];
    store.candidatesData = [unknownCandidate];
    render(<NodeDetailDialog {...baseProps} />);
    expect(screen.queryByTestId('infer-device-type-button')).not.toBeInTheDocument();
  });

  it('hides action button when firmwareTypeCode is absent', () => {
    store.candidatesData = [noFwCandidate];
    render(<NodeDetailDialog {...baseProps} />);
    expect(screen.queryByTestId('infer-device-type-button')).not.toBeInTheDocument();
  });

  it('clicking on unknown firmware calls router.push with prefill query param', async () => {
    store.candidatesData = [unknownCandidate];
    mocks.inferMutateAsync.mockResolvedValue({ alreadyExists: false, prefill: inferredPrefill, known: false, needsReview: true });

    render(<NodeDetailDialog {...baseProps} />);
    fireEvent.click(screen.getByTestId('infer-device-type-button'));

    await waitFor(() => {
      expect(mocks.inferMutateAsync).toHaveBeenCalledWith({ hwid: 'hwid-unknown-001' });
      const pushCall = mocks.routerPush.mock.calls[0]?.[0] as string;
      expect(pushCall).toMatch('/admin/device-types/new?prefill=');
      const prefillParam = new URL(pushCall, 'http://localhost').searchParams.get('prefill');
      expect(prefillParam).toBeTruthy();
      const parsed = JSON.parse(decodeURIComponent(prefillParam!));
      expect(parsed.id).toBe('auto-unknown-sensor');
    });
  });

  it('does NOT navigate when alreadyExists is true — shows existing-type toast instead', async () => {
    store.candidatesData = [unknownCandidate];
    mocks.inferMutateAsync.mockResolvedValue({ alreadyExists: true, deviceTypeId: 'registered-dt-1' });

    render(<NodeDetailDialog {...baseProps} />);
    fireEvent.click(screen.getByTestId('infer-device-type-button'));

    await waitFor(() => {
      expect(mocks.toastSuccess).toHaveBeenCalled();
      expect(mocks.routerPush).not.toHaveBeenCalled();
    });
  });

  it('shows error toast when inferFromSignal throws', async () => {
    store.candidatesData = [unknownCandidate];
    mocks.inferMutateAsync.mockRejectedValue(new Error('network error'));

    render(<NodeDetailDialog {...baseProps} />);
    fireEvent.click(screen.getByTestId('infer-device-type-button'));

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalled();
      expect(mocks.routerPush).not.toHaveBeenCalled();
    });
  });
});
