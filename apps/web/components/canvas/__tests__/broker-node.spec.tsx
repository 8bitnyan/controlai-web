import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { LiveTelemetryAggregate } from '@/stores/live-telemetry-store';

// ─── useLiveTelemetryAggregate mock ──────────────────────────────────────────

const mockAggregate = vi.fn(() => ({ anyFresh: false, windowCount: 0 } as LiveTelemetryAggregate));

vi.mock('@/stores/live-telemetry-store', () => ({
  useLiveTelemetryAggregate: () => mockAggregate(),
}));

// ─── canvas-store mock ────────────────────────────────────────────────────────

vi.mock('@/stores/canvas-store', () => ({
  useCanvasStore: (sel: (s: unknown) => unknown) =>
    sel({ getDeviceByCanvasNodeId: () => undefined }),
}));

// ─── Other dependency mocks ───────────────────────────────────────────────────

vi.mock('@controlai-web/shared-types', () => ({
  getDeviceType: () => ({
    visual: { iconRef: 'Server', accentColor: '#000' },
    category: 'broker',
    displayName: 'Broker',
    ports: [],
  }),
}));

vi.mock('../canvas-context', () => ({
  useCanvasContext: () => ({ orgId: 'o1', siteGroupId: 's1', projectId: 'proj-1' }),
}));

vi.mock('../nodes/broker-provisioning-panel', () => ({
  BrokerProvisioningPanel: () => null,
}));

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    deviceType: { get: { useQuery: () => ({ data: undefined }) } },
    broker: { list: { useQuery: () => ({ data: [] }) } },
    provisioning: {
      broker: {
        list: { useQuery: () => ({ data: [], refetch: vi.fn() }) },
      },
    },
  },
}));

vi.mock('../nodes/status-dot', () => ({
  StatusDot: ({ isFresh }: { isFresh?: boolean }) => (
    <span data-testid="status-dot" data-is-fresh={String(isFresh)} />
  ),
}));

vi.mock('../nodes/node-config-dialog', () => ({ NodeConfigDialog: () => null }));
vi.mock('../nodes/node-detail-dialog', () => ({ NodeDetailDialog: () => null }));

vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  Position: { Left: 'left', Right: 'right' },
}));

// ─── Component import (after mocks) ──────────────────────────────────────────

import BrokerNode from '../nodes/broker-node';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeNodeProps(overrides: Record<string, unknown> = {}) {
  return {
    id: 'broker-1',
    selected: false,
    data: { label: 'Main Broker', deviceTypeId: 'mqtt-broker' } as unknown,
    dragging: false,
    type: 'broker',
    zIndex: 1,
    isConnectable: true,
    draggable: true,
    selectable: true,
    deletable: true,
    positionAbsoluteX: 0,
    positionAbsoluteY: 0,
    ...overrides,
  } as Parameters<typeof BrokerNode>[0];
}

// ─── Reset mocks ──────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('BrokerNode — aggregate active state', () => {
  it('renders active activity label when anyFresh=true', () => {
    mockAggregate.mockReturnValue({ anyFresh: true, windowCount: 12 });
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByTestId('broker-activity-label')).toHaveTextContent('Active');
  });

  it('passes isFresh=true to StatusDot when anyFresh=true', () => {
    mockAggregate.mockReturnValue({ anyFresh: true, windowCount: 5 });
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByTestId('status-dot')).toHaveAttribute('data-is-fresh', 'true');
  });

  it('shows windowCount when anyFresh=true and windowCount > 0', () => {
    mockAggregate.mockReturnValue({ anyFresh: true, windowCount: 7 });
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByText('(7)')).toBeInTheDocument();
  });
});

describe('BrokerNode — aggregate idle state', () => {
  it('renders idle activity label when anyFresh=false', () => {
    mockAggregate.mockReturnValue({ anyFresh: false, windowCount: 0 });
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByTestId('broker-activity-label')).toHaveTextContent('Idle');
  });

  it('passes isFresh=false to StatusDot when anyFresh=false', () => {
    mockAggregate.mockReturnValue({ anyFresh: false, windowCount: 0 });
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByTestId('status-dot')).toHaveAttribute('data-is-fresh', 'false');
  });

  it('does not show windowCount count badge when idle', () => {
    mockAggregate.mockReturnValue({ anyFresh: false, windowCount: 0 });
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.queryByText('(0)')).not.toBeInTheDocument();
  });
});

describe('BrokerNode — node structure', () => {
  it('renders the broker node container', () => {
    mockAggregate.mockReturnValue({ anyFresh: false, windowCount: 0 });
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByTestId('broker-node')).toBeInTheDocument();
  });

  it('renders the label from node data', () => {
    mockAggregate.mockReturnValue({ anyFresh: false, windowCount: 0 });
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByText('Main Broker')).toBeInTheDocument();
  });
});
