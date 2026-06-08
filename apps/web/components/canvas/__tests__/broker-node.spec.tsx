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

/**
 * Mutable provisioning.broker.list mock — tests can override `mockProvisionedBrokers`
 * to control what the new provisioning layer returns for the canvas node.
 */
let mockProvisionedBrokers: Array<{ id: string; status: string }> = [];

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    deviceType: { get: { useQuery: () => ({ data: undefined }) } },
    broker: { list: { useQuery: () => ({ data: [] }) } },
    provisioning: {
      broker: {
        list: {
          useQuery: (_input: unknown, _opts: unknown) => ({
            data: mockProvisionedBrokers,
            refetch: vi.fn(),
          }),
        },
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
  // Reset the provisioning list to empty (unprovisioned) by default
  mockProvisionedBrokers = [];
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

// ── Provisioning layer status integration ─────────────────────────────────────

describe('BrokerNode — provisioning status (new layer)', () => {
  it('shows "Not provisioned" and Provision button when no broker is bound', () => {
    mockAggregate.mockReturnValue({ anyFresh: false, windowCount: 0 });
    mockProvisionedBrokers = [];
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByText('Not provisioned')).toBeInTheDocument();
    expect(screen.getByTestId('broker-provision-open-button')).toBeInTheDocument();
    expect(screen.queryByTestId('broker-manage-button')).not.toBeInTheDocument();
  });

  it('shows RUNNING status label and Manage button when broker is RUNNING', () => {
    mockAggregate.mockReturnValue({ anyFresh: false, windowCount: 0 });
    mockProvisionedBrokers = [{ id: 'pb-1', status: 'RUNNING' }];
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByTestId('provision-status-label')).toHaveTextContent('Running');
    expect(screen.getByTestId('broker-manage-button')).toBeInTheDocument();
    expect(screen.queryByTestId('broker-provision-open-button')).not.toBeInTheDocument();
  });

  it('shows PROVISIONING status label when broker is still provisioning', () => {
    mockAggregate.mockReturnValue({ anyFresh: false, windowCount: 0 });
    mockProvisionedBrokers = [{ id: 'pb-2', status: 'PROVISIONING' }];
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByTestId('provision-status-label')).toHaveTextContent('Provisioning');
  });

  it('shows STOPPED status label when broker is stopped', () => {
    mockAggregate.mockReturnValue({ anyFresh: false, windowCount: 0 });
    mockProvisionedBrokers = [{ id: 'pb-3', status: 'STOPPED' }];
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByTestId('provision-status-label')).toHaveTextContent('Stopped');
  });

  it('shows FAILED status label when broker is in failed state', () => {
    mockAggregate.mockReturnValue({ anyFresh: false, windowCount: 0 });
    mockProvisionedBrokers = [{ id: 'pb-4', status: 'FAILED' }];
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByTestId('provision-status-label')).toHaveTextContent('Failed');
  });

  it('treats DELETED broker as unprovisioned (shows Not provisioned)', () => {
    mockAggregate.mockReturnValue({ anyFresh: false, windowCount: 0 });
    // DELETED broker is filtered out — the node should show the unprovisioned state
    mockProvisionedBrokers = [{ id: 'pb-5', status: 'DELETED' }];
    render(<BrokerNode {...makeNodeProps()} />);
    expect(screen.getByText('Not provisioned')).toBeInTheDocument();
    expect(screen.getByTestId('broker-provision-open-button')).toBeInTheDocument();
  });
});
