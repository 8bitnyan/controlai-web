/**
 * Component tests for the Canvas delete-confirmation dialog.
 *
 * Verifies:
 *  - Dialog opens when the toolbar Trash button is clicked
 *  - Shows a "released devices" warning when selected nodes include registered devices
 *  - Shows a plain confirmation when no selected node has a registered device
 *  - Clicking Delete calls deleteElements (and only then)
 *  - Clicking Cancel leaves nodes untouched (deleteElements is not called)
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// ─── Hoisted mocks ────────────────────────────────────────────────────────────

const { mockDeleteElements, mockGetDeviceByCanvasNodeId, mockCanvasStore } = vi.hoisted(() => {
  const mockDeleteElements = vi.fn();
  const mockGetDeviceByCanvasNodeId = vi.fn();

  const baseStoreState = {
    nodes: [] as { id: string; type: string; selected: boolean; position: { x: number; y: number }; data: Record<string, unknown> }[],
    edges: [] as unknown[],
    onNodesChange: vi.fn(),
    onEdgesChange: vi.fn(),
    onConnect: vi.fn(),
    addNode: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    canUndo: false,
    canRedo: false,
    isDirty: false,
    lastSaved: null,
    markSaved: vi.fn(),
    loadConfig: vi.fn(),
    getDeviceByCanvasNodeId: mockGetDeviceByCanvasNodeId,
    bulkSetNodeDevices: vi.fn(),
  };

  const mockCanvasStore = Object.assign(
    (_selector?: unknown) => baseStoreState,
    { getState: () => baseStoreState },
  );

  return { mockDeleteElements, mockGetDeviceByCanvasNodeId, mockCanvasStore };
});

// ─── @xyflow/react ────────────────────────────────────────────────────────────

vi.mock('@xyflow/react', () => ({
  ReactFlow: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="react-flow">{children}</div>
  ),
  Background: () => null,
  Controls: () => null,
  MiniMap: () => null,
  useReactFlow: () => ({
    screenToFlowPosition: vi.fn((p: { x: number; y: number }) => p),
    deleteElements: mockDeleteElements,
    fitView: vi.fn(),
  }),
}));

// ─── Canvas store ─────────────────────────────────────────────────────────────

vi.mock('@/stores/canvas-store', () => ({
  useCanvasStore: mockCanvasStore,
}));

// ─── trpc ─────────────────────────────────────────────────────────────────────

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    stream: {
      deviceTypeOnChanged: {
        useSubscription: vi.fn(),
      },
    },
    nodeConfig: {
      load: { useQuery: () => ({ data: null }) },
      save: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    },
    device: {
      list: { useQuery: () => ({ data: [] }) },
    },
    provision: {
      status: { useQuery: () => ({ data: null }) },
    },
    useUtils: () => ({
      deviceType: {
        list: { invalidate: vi.fn() },
        get: { invalidate: vi.fn() },
        allKnownTags: { invalidate: vi.fn() },
      },
      device: { list: { invalidate: vi.fn() } },
      nodeConfig: { load: { invalidate: vi.fn() } },
    }),
  },
}));

// ─── UI components ────────────────────────────────────────────────────────────

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    disabled,
    variant,
    'aria-label': ariaLabel,
  }: {
    children?: React.ReactNode;
    onClick?: React.MouseEventHandler<HTMLButtonElement>;
    disabled?: boolean;
    variant?: string;
    'aria-label'?: string;
  }) => (
    <button
      onClick={onClick}
      disabled={disabled}
      data-variant={variant}
      aria-label={ariaLabel}
    >
      {children}
    </button>
  ),
}));

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({
    children,
    open,
  }: {
    children: React.ReactNode;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
  }) => (open ? <div data-testid="delete-dialog">{children}</div> : null),
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="dialog-content">{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="dialog-footer">{children}</div>
  ),
}));

// ─── Canvas child components ──────────────────────────────────────────────────

vi.mock('@/components/canvas/canvas-context', () => ({
  CanvasContextProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/components/canvas/node-palette', () => ({
  NodePalette: () => <div data-testid="node-palette" />,
}));

vi.mock('@/components/canvas/apply-modal', () => ({
  ApplyModal: () => <div data-testid="apply-modal" />,
}));

vi.mock('@/components/canvas/topic-schema-pill', () => ({
  TopicSchemaPill: () => null,
}));

vi.mock('@/components/canvas/nodes/device-node', () => ({
  default: () => null,
}));

vi.mock('@/components/canvas/nodes/orphan-node', () => ({
  default: () => null,
}));

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

vi.mock('@controlai-web/shared-types', async (importOriginal) => {
  const original = await importOriginal<typeof import('@controlai-web/shared-types')>();
  return { ...original };
});

vi.mock('lucide-react', () => ({
  RotateCcw: () => null,
  RotateCw: () => null,
  Trash2: () => <span>trash</span>,
  Maximize2: () => null,
  Loader2: () => null,
  Save: () => null,
}));

// ─── Subject under test ───────────────────────────────────────────────────────

import { Canvas } from '../canvas';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const DEFAULT_PROPS = {
  orgId: 'org-1',
  projectId: 'proj-1',
  siteGroupId: 'sg-1',
};

function renderCanvas() {
  return render(<Canvas {...DEFAULT_PROPS} />);
}

function clickDeleteButton() {
  // The toolbar Delete button is the one with aria-label="Delete selected"
  fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }));
}

// ─── Tests ────────────────────────────────────────────────────────────────────

const TWO_SELECTED_NODES = [
  { id: 'node-1', type: 'sensor', selected: true, position: { x: 0, y: 0 }, data: {} },
  { id: 'node-2', type: 'sensor', selected: true, position: { x: 100, y: 0 }, data: {} },
];

describe('Canvas delete-confirmation dialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Mutate the shared baseStoreState via getState() reference
    const state = mockCanvasStore.getState();
    state.nodes = [...TWO_SELECTED_NODES];
  });

  it('opens the dialog when the Trash toolbar button is clicked', () => {
    mockGetDeviceByCanvasNodeId.mockReturnValue(null);
    renderCanvas();

    expect(screen.queryByTestId('delete-dialog')).not.toBeInTheDocument();
    clickDeleteButton();
    expect(screen.getByTestId('delete-dialog')).toBeInTheDocument();
  });

  it('shows a released-devices warning when selection includes registered devices', () => {
    // node-1 is REGISTERED, node-2 is UNREGISTERED
    mockGetDeviceByCanvasNodeId.mockImplementation((nodeId: string) => {
      if (nodeId === 'node-1') return { registrationState: 'REGISTERED' };
      return { registrationState: 'UNREGISTERED' };
    });

    renderCanvas();
    clickDeleteButton();

    expect(screen.getByText(/1 registered device will be released/i)).toBeInTheDocument();
  });

  it('shows plain delete confirmation when no registered devices are selected', () => {
    mockGetDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'UNREGISTERED' });

    renderCanvas();
    clickDeleteButton();

    expect(screen.getByText(/permanently removed from the canvas/i)).toBeInTheDocument();
    expect(screen.queryByText(/released/i)).not.toBeInTheDocument();
  });

  it('calls deleteElements on confirm and closes the dialog', () => {
    mockGetDeviceByCanvasNodeId.mockReturnValue(null);

    renderCanvas();
    clickDeleteButton();

    // Scope to the dialog footer to avoid ambiguity with the toolbar "Delete selected" button
    const dialogFooter = screen.getByTestId('dialog-footer');
    const deleteBtn = dialogFooter.querySelector('[data-variant="destructive"]') as HTMLButtonElement;
    fireEvent.click(deleteBtn);

    expect(mockDeleteElements).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('delete-dialog')).not.toBeInTheDocument();
  });

  it('does NOT call deleteElements when Cancel is clicked', () => {
    mockGetDeviceByCanvasNodeId.mockReturnValue(null);

    renderCanvas();
    clickDeleteButton();

    const cancelBtn = screen.getByRole('button', { name: /cancel/i });
    fireEvent.click(cancelBtn);

    expect(mockDeleteElements).not.toHaveBeenCalled();
    expect(screen.queryByTestId('delete-dialog')).not.toBeInTheDocument();
  });

  it('pluralises "devices" when multiple registered nodes are selected', () => {
    mockGetDeviceByCanvasNodeId.mockReturnValue({ registrationState: 'REGISTERED' });

    renderCanvas();
    clickDeleteButton();

    expect(screen.getByText(/2 registered devices will be released/i)).toBeInTheDocument();
  });
});
