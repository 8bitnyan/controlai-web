import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NodeDetailDialog } from '../nodes/node-detail-dialog';

// ── trpc mock ──────────────────────────────────────────────────────────────────
// vi.mock factories are hoisted to the top of the file, so vi.hoisted() is needed
// to ensure these mock functions are initialised before the factory runs.
const { mockInvalidate, mockMutate, mockListMatchesQuery, mockAssignMutation } = vi.hoisted(() => ({
  mockInvalidate: vi.fn(),
  mockMutate: vi.fn(),
  mockListMatchesQuery: vi.fn(),
  mockAssignMutation: vi.fn(),
}));

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    useUtils: () => ({
      device: { list: { invalidate: mockInvalidate } },
      incomingDevice: {
        listForSiteGroup: { invalidate: mockInvalidate },
        listMatchesForNode: { invalidate: mockInvalidate },
      },
    }),
    incomingDevice: {
      listMatchesForNode: { useQuery: mockListMatchesQuery },
      assignToNode: { useMutation: mockAssignMutation },
    },
  },
}));

vi.mock('@/components/ui/use-toast', () => ({ toast: vi.fn() }));

// ── minimal manifest ───────────────────────────────────────────────────────────
const manifest = {
  id: 'daejak-vm',
  displayName: 'Daejak VM',
  manufacturer: 'Daejak',
  model: 'VM1',
  category: 'sensor',
  version: '1.0',
  ports: [],
  visual: { iconRef: 'Box', accentColor: '#888' },
};

const BASE_PROPS = {
  open: true,
  onClose: vi.fn(),
  nodeId: 'n1',
  manifest,
  data: { label: 'test-node', deviceTypeId: 'daejak-vm' } as any,
  identity: null,
  orgId: 'org1',
  siteGroupId: 'sg1',
  onEditConfig: vi.fn(),
};

describe('NodeDetailDialog — Assign device section', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default mutation mock — noop
    mockAssignMutation.mockReturnValue({ mutate: mockMutate, isPending: false, isError: false, error: null });
  });

  it('renders Assign device section for an UNREGISTERED device', () => {
    mockListMatchesQuery.mockReturnValue({ isLoading: false, isError: false, data: [] });
    render(
      <NodeDetailDialog
        {...BASE_PROPS}
        device={{ deviceKey: 'dev1', registrationState: 'UNREGISTERED', realUuid: null }}
      />,
    );
    expect(screen.getByText('Assign device')).toBeInTheDocument();
  });

  it('does NOT render Assign device section for a REGISTERED device', () => {
    mockListMatchesQuery.mockReturnValue({ isLoading: false, isError: false, data: [] });
    render(
      <NodeDetailDialog
        {...BASE_PROPS}
        device={{ deviceKey: 'dev1', registrationState: 'REGISTERED', realUuid: 'HW-1' }}
      />,
    );
    expect(screen.queryByText('Assign device')).toBeNull();
  });

  it('shows loading spinner while query is in flight', () => {
    mockListMatchesQuery.mockReturnValue({ isLoading: true, isError: false, data: undefined });
    render(
      <NodeDetailDialog
        {...BASE_PROPS}
        device={{ deviceKey: 'dev1', registrationState: 'UNREGISTERED', realUuid: null }}
      />,
    );
    expect(screen.getByText(/Scanning for matching devices/i)).toBeInTheDocument();
  });

  it('shows error state when query fails', () => {
    mockListMatchesQuery.mockReturnValue({ isLoading: false, isError: true, data: undefined });
    render(
      <NodeDetailDialog
        {...BASE_PROPS}
        device={{ deviceKey: 'dev1', registrationState: 'UNREGISTERED', realUuid: null }}
      />,
    );
    expect(screen.getByText(/Failed to load discovered devices/i)).toBeInTheDocument();
  });

  it('shows empty state when no matches found', () => {
    mockListMatchesQuery.mockReturnValue({ isLoading: false, isError: false, data: [] });
    render(
      <NodeDetailDialog
        {...BASE_PROPS}
        device={{ deviceKey: 'dev1', registrationState: 'UNREGISTERED', realUuid: null }}
      />,
    );
    expect(screen.getByText(/No matching discovered devices yet/i)).toBeInTheDocument();
  });

  it('renders match rows with hwid, firmware code, and Assign button', () => {
    mockListMatchesQuery.mockReturnValue({
      isLoading: false,
      isError: false,
      data: [
        { id: 'in1', hwid: 'HW-ABC-001', firmwareTypeCode: 'MODULES_VM', lastSeenAt: new Date('2026-01-01T00:00:00Z'), lastTopic: 'site/sensor/data' },
      ],
    });
    render(
      <NodeDetailDialog
        {...BASE_PROPS}
        device={{ deviceKey: 'dev1', registrationState: 'UNREGISTERED', realUuid: null }}
      />,
    );
    expect(screen.getByText('HW-ABC-001')).toBeInTheDocument();
    expect(screen.getByText('MODULES_VM')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Assign/i })).toBeInTheDocument();
  });

  it('calls assignToNode mutation with correct args when Assign is clicked', async () => {
    mockListMatchesQuery.mockReturnValue({
      isLoading: false,
      isError: false,
      data: [
        { id: 'in1', hwid: 'HW-ABC-001', firmwareTypeCode: 'MODULES_VM', lastSeenAt: new Date(), lastTopic: null },
      ],
    });
    mockAssignMutation.mockReturnValue({ mutate: mockMutate, isPending: false, isError: false, error: null });

    render(
      <NodeDetailDialog
        {...BASE_PROPS}
        device={{ deviceKey: 'dev1', registrationState: 'UNREGISTERED', realUuid: null }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Assign/i }));

    expect(mockMutate).toHaveBeenCalledWith({
      orgId: 'org1',
      deviceKey: 'dev1',
      incomingId: 'in1',
    });
  });

  it('invalidates device.list and incomingDevice.listForSiteGroup on success', async () => {
    let onSuccessCb: (() => void) | undefined;
    mockAssignMutation.mockImplementation(({ onSuccess }: { onSuccess?: () => void }) => {
      onSuccessCb = onSuccess;
      return { mutate: mockMutate, isPending: false, isError: false, error: null };
    });
    mockListMatchesQuery.mockReturnValue({
      isLoading: false,
      isError: false,
      data: [{ id: 'in1', hwid: 'HW-1', firmwareTypeCode: 'MODULES_VM', lastSeenAt: new Date(), lastTopic: null }],
    });

    render(
      <NodeDetailDialog
        {...BASE_PROPS}
        device={{ deviceKey: 'dev1', registrationState: 'UNREGISTERED', realUuid: null }}
      />,
    );

    // Trigger onSuccess manually (simulating a successful mutation response)
    await waitFor(() => expect(onSuccessCb).toBeDefined());
    onSuccessCb?.();

    // All three query caches must be invalidated
    expect(mockInvalidate).toHaveBeenCalledTimes(3);
  });

  it('shows inline error message when mutation fails', () => {
    mockAssignMutation.mockReturnValue({
      mutate: mockMutate,
      isPending: false,
      isError: true,
      error: { message: '펌웨어 타입이 일치하지 않아 할당할 수 없습니다' },
    });
    mockListMatchesQuery.mockReturnValue({
      isLoading: false,
      isError: false,
      data: [{ id: 'in1', hwid: 'HW-1', firmwareTypeCode: 'MODULES_VM', lastSeenAt: new Date(), lastTopic: null }],
    });

    render(
      <NodeDetailDialog
        {...BASE_PROPS}
        device={{ deviceKey: 'dev1', registrationState: 'UNREGISTERED', realUuid: null }}
      />,
    );

    expect(screen.getByText(/펌웨어 타입이 일치하지 않아 할당할 수 없습니다/i)).toBeInTheDocument();
  });
});
