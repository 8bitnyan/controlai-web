import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

// ─── Hoisted refs ─────────────────────────────────────────────────────────────

const {
  upsertMutateAsync,
  deleteMutateAsync,
  useSiteInboundMock,
  screenToFlowPositionMock,
  onNodeDragStopRef,
  onNodesChangeRef,
  nodesRef,
  modeRef,
  setModeMock,
  STABLE_PLACEMENTS,
  STABLE_DEVICES,
} = vi.hoisted(() => {
  const onNodeDragStopRef = { current: undefined as undefined | ((e: unknown, node: unknown) => void) };
  const onNodesChangeRef = { current: undefined as undefined | ((changes: unknown[]) => void) };
  const nodesRef = { current: [] as unknown[] };
  const modeRef = { current: 'simple' as string };
  const setModeMock = vi.fn((m: string) => { modeRef.current = m; });

  // Stable (same reference) mock data — prevents infinite render loops in effects
  const STABLE_PLACEMENTS = [{ id: 'placement-1', deviceKey: 'dev-key-1', x: 50, y: 75 }];
  const STABLE_DEVICES = [
    { deviceKey: 'dev-key-1', canvasNodeId: 'canvas-node-1', registrationState: 'REGISTERED' },
    { deviceKey: 'dev-key-2', canvasNodeId: 'canvas-node-2', registrationState: 'UNREGISTERED' },
  ];

  return {
    upsertMutateAsync: vi.fn(),
    deleteMutateAsync: vi.fn(),
    useSiteInboundMock: vi.fn(),
    screenToFlowPositionMock: vi.fn((pos: { x: number; y: number }) => pos),
    onNodeDragStopRef,
    onNodesChangeRef,
    nodesRef,
    modeRef,
    setModeMock,
    STABLE_PLACEMENTS,
    STABLE_DEVICES,
  };
});

// ─── @xyflow/react mock ───────────────────────────────────────────────────────

vi.mock('@xyflow/react', () => ({
  ReactFlowProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ReactFlow: ({
    nodes,
    onNodeDragStop,
    onNodesChange,
    nodesDraggable,
  }: {
    nodes: unknown[];
    onNodeDragStop?: (e: unknown, node: unknown) => void;
    onNodesChange?: (changes: unknown[]) => void;
    nodesDraggable?: boolean;
  }) => {
    // Capture latest callbacks and nodes for assertions
    onNodeDragStopRef.current = onNodeDragStop;
    onNodesChangeRef.current = onNodesChange;
    nodesRef.current = nodes;
    return (
      <div
        data-testid="react-flow"
        data-nodes-draggable={String(nodesDraggable)}
      >
        {nodes.map((n: unknown) => {
          const node = n as { id: string; position: { x: number; y: number }; selected?: boolean };
          return (
            <div
              key={node.id}
              data-testid={`node-${node.id}`}
              data-x={node.position.x}
              data-y={node.position.y}
            />
          );
        })}
      </div>
    );
  },
  useReactFlow: () => ({ screenToFlowPosition: screenToFlowPositionMock }),
  applyNodeChanges: (
    changes: Array<{ id?: string; type: string; selected?: boolean }>,
    nodes: Array<{ id: string; [k: string]: unknown }>,
  ) => {
    // Handle selection changes so Delete-key tests can select nodes
    return nodes.map((node) => {
      const change = changes.find((c) => c.id === node.id && c.type === 'select');
      if (change) return { ...node, selected: change.selected };
      return node;
    });
  },
}));

// ─── trpc mock ────────────────────────────────────────────────────────────────

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    devicePlacement: {
      listByFloorPlan: {
        useQuery: () => ({ data: STABLE_PLACEMENTS }),
      },
      upsert: {
        useMutation: () => ({ mutateAsync: upsertMutateAsync }),
      },
      delete: {
        useMutation: () => ({ mutateAsync: deleteMutateAsync }),
      },
    },
    device: {
      list: {
        useQuery: () => ({ data: STABLE_DEVICES }),
      },
    },
    deviceType: {
      list: {
        useQuery: () => ({
          data: [{ id: 'dt-1', displayName: 'Temperature Sensor', category: 'sensor' }],
        }),
      },
    },
    useUtils: () => ({
      devicePlacement: {
        listByFloorPlan: {
          invalidate: vi.fn().mockResolvedValue(undefined),
        },
      },
    }),
  },
}));

// ─── useSiteInbound mock ──────────────────────────────────────────────────────

vi.mock('@/hooks/use-site-inbound', () => ({
  useSiteInbound: (args: unknown) => useSiteInboundMock(args),
}));

// ─── use-floor-plan-mode mock ─────────────────────────────────────────────────

vi.mock('@/hooks/use-floor-plan-mode', () => ({
  useFloorPlanMode: (_id: string) => [modeRef.current, setModeMock],
}));

// ─── canvas-store mock ────────────────────────────────────────────────────────

vi.mock('@/stores/canvas-store', () => ({
  useCanvasStore: (selector: (s: { updateNodeTelemetry: () => void }) => unknown) =>
    selector({ updateNodeTelemetry: vi.fn() }),
}));

// ─── Child component mocks ────────────────────────────────────────────────────

vi.mock('../floor-plan-device-node', () => ({
  default: () => <div data-testid="fp-device-node" />,
}));

vi.mock('../floor-plan-background-node', () => ({
  default: () => <div data-testid="fp-bg-node" />,
}));

vi.mock('../unplaced-devices-sidebar', () => ({
  UnplacedDevicesSidebar: ({ devices, enabled }: { devices: unknown[]; enabled: boolean; deviceTypeLabels?: unknown }) => (
    <div data-testid="unplaced-sidebar" data-enabled={String(enabled)} data-count={devices.length} />
  ),
}));

vi.mock('@/lib/utils', () => ({ cn: (...classes: string[]) => classes.filter(Boolean).join(' ') }));

// ─── Component import (after mocks) ──────────────────────────────────────────

import { FloorPlanEditor } from '../floor-plan-editor';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const FLOOR_PLAN = {
  id: 'fp-1',
  imageUrl: 'https://example.com/plan.png',
  imageWidth: 2000,
  imageHeight: 1000,
};

function renderEditor() {
  return render(
    <FloorPlanEditor orgId="org-1" siteId="site-1" floorPlan={FLOOR_PLAN} />,
  );
}

// ─── Tests ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  modeRef.current = 'simple';
});

describe('FloorPlanEditor', () => {
  // 10.1.1 — placement x=50, y=75 + image 2000×1000 → node at pixel (1000, 750)
  it('10.1.1: maps placement percentage coords to pixel positions', () => {
    renderEditor();

    // Node id = placement id = 'placement-1'
    const node = screen.getByTestId('node-placement-1');
    // x=50% of 2000 = 1000; y=75% of 1000 = 750
    expect(node).toHaveAttribute('data-x', '1000');
    expect(node).toHaveAttribute('data-y', '750');
  });

  // 10.1.2 — drag stop → upsert called with percent coords
  it('10.1.2: onNodeDragStop calls upsert with percent coordinates', async () => {
    renderEditor();

    upsertMutateAsync.mockResolvedValue({});

    // Trigger drag stop with a node at pixel position (1600, 800) on 2000×1000 image
    // Expected: x = (1600/2000)*100 = 80, y = (800/1000)*100 = 80
    const draggedNode = {
      id: 'placement-1',
      position: { x: 1600, y: 800 },
      selected: false,
      data: { deviceKey: 'dev-key-1', name: 'canvas-node-1', registrationState: 'REGISTERED', viewMode: 'simple' },
    };

    // Enter edit mode first by clicking the toggle
    const editToggle = screen.getByTestId('edit-mode-toggle');
    await act(async () => { fireEvent.click(editToggle); });

    // Call the captured onNodeDragStop handler
    await act(async () => {
      onNodeDragStopRef.current?.(new MouseEvent('mouseup'), draggedNode);
    });

    expect(upsertMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: 'org-1',
        floorPlanId: 'fp-1',
        deviceKey: 'dev-key-1',
        x: 80,
        y: 80,
      }),
    );
  });

  // 10.1.3 — drop from sidebar → upsert new placement
  it('10.1.3: drop event calls upsert for new placement', async () => {
    renderEditor();

    upsertMutateAsync.mockResolvedValue({});

    // screenToFlowPosition returns { x: 500, y: 250 } → 500/2000*100=25, 250/1000*100=25
    screenToFlowPositionMock.mockReturnValue({ x: 500, y: 250 });

    // Enable edit mode
    const editToggle = screen.getByTestId('edit-mode-toggle');
    await act(async () => { fireEvent.click(editToggle); });

    const container = screen.getByTestId('fp-canvas-container');

    const dropEvent = new Event('drop', { bubbles: true }) as unknown as React.DragEvent;
    Object.defineProperty(dropEvent, 'preventDefault', { value: vi.fn() });
    Object.defineProperty(dropEvent, 'clientX', { value: 600 });
    Object.defineProperty(dropEvent, 'clientY', { value: 300 });
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: {
        getData: (key: string) => (key === 'application/floor-plan-device-key' ? 'dev-key-2' : ''),
        dropEffect: 'move',
      },
    });

    await act(async () => {
      fireEvent(container, dropEvent as unknown as Event);
    });

    expect(upsertMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: 'org-1',
        floorPlanId: 'fp-1',
        deviceKey: 'dev-key-2',
        x: 25,
        y: 25,
      }),
    );
  });

  // 10.1.4 — Delete key on selected node → devicePlacement.delete
  it('10.1.4: Delete key on selected node calls devicePlacement.delete', async () => {
    renderEditor();

    deleteMutateAsync.mockResolvedValue({ success: true });

    // Enable edit mode
    const editToggle = screen.getByTestId('edit-mode-toggle');
    await act(async () => { fireEvent.click(editToggle); });

    // Select 'placement-1' by firing a selection change through onNodesChange
    await act(async () => {
      onNodesChangeRef.current?.([
        { id: 'placement-1', type: 'select', selected: true },
      ]);
    });

    // Now fire Delete key — the component's nodes state should have the node selected
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Delete' });
    });

    expect(deleteMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: 'org-1',
        placementId: 'placement-1',
      }),
    );
  });

  // 10.1.5 — edit-mode off → no drag, sidebar hidden, no writes
  it('10.1.5: edit-mode off disables drag, hides sidebar, blocks writes', async () => {
    renderEditor();

    // Sidebar should not be visible initially (editMode = false)
    expect(screen.queryByTestId('unplaced-sidebar')).not.toBeInTheDocument();

    // ReactFlow nodesDraggable should be false
    const flow = screen.getByTestId('react-flow');
    expect(flow).toHaveAttribute('data-nodes-draggable', 'false');

    // Attempting drag stop with editMode=off: nothing is called
    const draggedNode = {
      id: 'placement-1',
      position: { x: 100, y: 100 },
      selected: false,
      data: { deviceKey: 'dev-key-1', viewMode: 'simple' },
    };
    await act(async () => {
      onNodeDragStopRef.current?.(new MouseEvent('mouseup'), draggedNode);
    });
    expect(upsertMutateAsync).not.toHaveBeenCalled();

    // Delete key with editMode=off: nothing is called (no selection needed — handler gates on editMode first)
    await act(async () => { fireEvent.keyDown(window, { key: 'Delete' }); });
    expect(deleteMutateAsync).not.toHaveBeenCalled();
  });

  // 10.1.6 — 5 mode toggles → useSiteInbound called with same args each time (SSE opened once)
  it('10.1.6: useSiteInbound is invoked with consistent args across mode toggles', async () => {
    renderEditor();

    const simpleBtn = screen.getByRole('button', { name: 'Simple' });
    const detailedBtn = screen.getByRole('button', { name: 'Detailed' });

    // Toggle mode 5 times
    for (let i = 0; i < 5; i++) {
      await act(async () => {
        fireEvent.click(i % 2 === 0 ? detailedBtn : simpleBtn);
      });
    }

    // useSiteInbound should have been called at least once
    expect(useSiteInboundMock).toHaveBeenCalled();

    // All calls must use the same orgId/siteGroupId/enabled — no reconnect
    const calls = useSiteInboundMock.mock.calls;
    const firstCall = (calls[0] ?? [])[0] as { orgId: string; siteGroupId: string; enabled: boolean };
    for (const [args] of calls) {
      const a = args as { orgId: string; siteGroupId: string; enabled: boolean };
      expect(a.orgId).toBe(firstCall.orgId);
      expect(a.siteGroupId).toBe(firstCall.siteGroupId);
      expect(a.enabled).toBe(true);
    }
  });
});
