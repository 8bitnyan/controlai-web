/**
 * Task 2.3 — Component tests for LiveBrokerLog
 *
 * Verifies:
 *  1. A simulated NDATA event → appears as the top (newest-first) row
 *  2. Expanding a row shows the raw topic + decoded payload via PayloadViewer
 *  3. Device/hwid filter narrows the visible rows
 *  4. Static IncomingDevicesTable still renders alongside LiveBrokerLog (page smoke)
 */

import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useLiveTelemetryStore } from '@/stores/live-telemetry-store';
import type { SiteGroupInboundEvent } from '@controlai-web/shared-types';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

// trpc — used by the incoming page test (smoke)
const mockSiteGroupToken = vi.fn();
const mockBrokerGetPoolId = vi.fn().mockReturnValue({ data: 'pool-1' });
vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    stream: {
      siteGroupToken: {
        useMutation: ({ onSuccess }: { onSuccess?: (v: { token: string; streamUrl: string }) => void } = {}) => ({
          mutate: mockSiteGroupToken,
          isPending: false,
        }),
      },
    },
    broker: {
      getPoolId: {
        useQuery: (_: unknown, opts: { enabled?: boolean }) =>
          opts?.enabled === false ? { data: undefined } : mockBrokerGetPoolId(),
      },
    },
    incomingDevice: {
      list: {
        useQuery: () => ({ data: [] }),
      },
      sweep: {
        useMutation: () => ({ mutate: vi.fn() }),
      },
      dismiss: {
        useMutation: () => ({ mutate: vi.fn() }),
      },
      pin: {
        useMutation: () => ({ mutate: vi.fn() }),
      },
    },
    device: {
      list: {
        useQuery: () => ({ data: [] }),
      },
    },
    useUtils: () => ({
      incomingDevice: {
        list: { invalidate: vi.fn() },
      },
    }),
  },
}));

// useSiteInbound — prevent real EventSource from opening
vi.mock('@/hooks/use-site-inbound', () => ({
  useSiteInbound: vi.fn(),
  isBrokerMessage: (e: unknown) =>
    !('event' in (e as object) && (e as { event: string }).event === 'incoming-device-upserted'),
  isIncomingDeviceUpsertedEvent: (e: unknown) =>
    'event' in (e as object) && (e as { event: string }).event === 'incoming-device-upserted',
}));

// next/navigation
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

// UI primitives used by IncomingDevicesTable / incoming page
vi.mock('@/components/ui/button', () => ({
  Button: ({ children, onClick, ...rest }: { children: React.ReactNode; onClick?: () => void; [k: string]: unknown }) => (
    <button onClick={onClick}>{children}</button>
  ),
}));
vi.mock('@/components/ui/badge', () => ({
  Badge: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
}));
vi.mock('@/components/brokers/link-to-existing-device-modal', () => ({
  LinkToExistingDeviceModal: () => null,
}));

// ---------------------------------------------------------------------------
// Component under test
// ---------------------------------------------------------------------------

import { LiveBrokerLog } from '../live-broker-log';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEvent(overrides: Partial<SiteGroupInboundEvent> = {}): SiteGroupInboundEvent {
  return {
    siteGroupId: 'site-1',
    topic: 'spBv1.0/group/NDATA/client-1',
    msgType: 'NDATA',
    clientId: 'client-1',
    ts: Date.now(),
    payloadSummary: 'voltage=3.3',
    source: 'sim',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

describe('LiveBrokerLog', () => {
  beforeEach(() => {
    useLiveTelemetryStore.getState().reset();
    vi.clearAllMocks();
  });

  // 1. NDATA event → top row (newest-first)
  it('shows a row for each ingested event, newest first', () => {
    const older = makeEvent({ ts: 1_000_000, clientId: 'old-client', msgType: 'NDATA' });
    const newer = makeEvent({ ts: 2_000_000, clientId: 'new-client', msgType: 'NDATA' });

    useLiveTelemetryStore.getState().ingestRaw(older);
    useLiveTelemetryStore.getState().ingestRaw(newer);

    render(<LiveBrokerLog />);

    const rows = screen.getAllByRole('row');
    // First data row (after thead) should be the NEWEST event
    const firstDataRow = rows[1];
    expect(firstDataRow).toHaveTextContent('new-client');
    // Second data row should be the older event
    const secondDataRow = rows[2];
    expect(secondDataRow).toHaveTextContent('old-client');
  });

  // 2. Expanding a row shows topic + decoded payload via PayloadViewer
  it('expanding a row shows the raw topic and decoded payload', () => {
    const event = makeEvent({
      topic: 'spBv1.0/grp/NDATA/client-1',
      decoded: { voltage: 3.3, type: 'SENSOR_V1' },
    });
    useLiveTelemetryStore.getState().ingestRaw(event);

    render(<LiveBrokerLog />);

    // Expand the first row by clicking the expandable tr
    const expandableRow = document.querySelector('tr.cursor-pointer');
    expect(expandableRow).not.toBeNull();
    fireEvent.click(expandableRow!);

    expect(screen.getByText(/topic:/)).toBeInTheDocument();
    expect(screen.getByText('spBv1.0/grp/NDATA/client-1')).toBeInTheDocument();
    // PayloadViewer renders the decoded JSON
    expect(screen.getByText('디코딩된 페이로드')).toBeInTheDocument();
    expect(screen.getAllByText(/voltage/).length).toBeGreaterThan(0);
  });

  // 3. Device/hwid filter narrows displayed rows
  it('filter by hwid narrows the displayed rows', () => {
    useLiveTelemetryStore.getState().ingestRaw(
      makeEvent({ clientId: 'GATEWAY-ALPHA', readings: [{ sensorId: 'node-alpha', value: 1.0, ts: Date.now() }] }),
    );
    useLiveTelemetryStore.getState().ingestRaw(
      makeEvent({ clientId: 'GATEWAY-BETA', readings: [{ sensorId: 'node-beta', value: 2.0, ts: Date.now() }] }),
    );

    render(<LiveBrokerLog />);

    // Initially both rows are visible
    expect(screen.getByText('GATEWAY-ALPHA')).toBeInTheDocument();
    expect(screen.getByText('GATEWAY-BETA')).toBeInTheDocument();

    // Filter to alpha
    const input = screen.getByPlaceholderText('Filter by clientId or sensorId…');
    fireEvent.change(input, { target: { value: 'ALPHA' } });

    expect(screen.getByText('GATEWAY-ALPHA')).toBeInTheDocument();
    expect(screen.queryByText('GATEWAY-BETA')).not.toBeInTheDocument();
  });

  it('filter by sensorId narrows rows', () => {
    useLiveTelemetryStore.getState().ingestRaw(
      makeEvent({ clientId: 'gw-1', readings: [{ sensorId: 'sensor-XYZ', value: 5, ts: Date.now() }] }),
    );
    useLiveTelemetryStore.getState().ingestRaw(
      makeEvent({ clientId: 'gw-1', readings: [{ sensorId: 'sensor-ABC', value: 6, ts: Date.now() }] }),
    );

    render(<LiveBrokerLog />);

    const input = screen.getByPlaceholderText('Filter by clientId or sensorId…');
    fireEvent.change(input, { target: { value: 'XYZ' } });

    expect(screen.getByText(/sensor-XYZ/)).toBeInTheDocument();
    expect(screen.queryByText(/sensor-ABC/)).not.toBeInTheDocument();
  });

  it('shows waiting message when ring is empty', () => {
    render(<LiveBrokerLog />);
    expect(screen.getByText('Waiting for messages…')).toBeInTheDocument();
  });

  it('shows no-match message when filter eliminates all rows', () => {
    useLiveTelemetryStore.getState().ingestRaw(makeEvent({ clientId: 'gw-1' }));

    render(<LiveBrokerLog />);

    fireEvent.change(screen.getByPlaceholderText('Filter by clientId or sensorId…'), {
      target: { value: 'NOMATCH99' },
    });

    expect(screen.getByText('No messages match filter.')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// 4. Incoming page smoke — IncomingDevicesTable still renders
// ---------------------------------------------------------------------------

describe('IncomingPage — LiveBrokerLog + IncomingDevicesTable coexist', () => {
  beforeEach(() => {
    useLiveTelemetryStore.getState().reset();
    vi.clearAllMocks();
  });

  it('renders IncomingDevicesTable empty state alongside LiveBrokerLog', async () => {
    // Lazy-import the page after mocks are installed
    const { default: IncomingPage } = await import(
      '@/app/(app)/orgs/[orgId]/projects/[projectId]/sites/[siteId]/brokers/[brokerId]/incoming/page'
    );

    const params = Promise.resolve({
      orgId: 'org-1',
      projectId: 'proj-1',
      siteId: 'site-1',
      brokerId: 'broker-1',
    });

    render(<IncomingPage params={params} />);

    // IncomingDevicesTable empty state (data=[])
    expect(
      screen.getByText(
        '아직 들어온 디바이스가 없습니다. 브로커 풀에서 디바이스 신호가 감지되면 여기에 표시됩니다.',
      ),
    ).toBeInTheDocument();

    // LiveBrokerLog also mounts (shows waiting message)
    expect(screen.getByText('Waiting for messages…')).toBeInTheDocument();

    // Header
    expect(screen.getByText('들어오는 디바이스')).toBeInTheDocument();
  });
});
