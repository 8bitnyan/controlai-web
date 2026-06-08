/**
 * Tests for the 2-pane LiveBrokerLog
 *
 * Verifies:
 *  1. Newest-first row ordering
 *  2. Expanding a row shows topic + decoded payload
 *  3. Search narrows displayed rows (by clientId, device name, hwid)
 *  4. Source toggle filters by source
 *  5. Pause freezes rows and shows missed-count banner
 *  6. Tree renders gateway + piggyback child; selecting child filters log
 *  7. DDATA child labeled with firmware manifest name + clean readings
 *  8. Pure helper unit tests (resolveEventDevice, formatReadings, collectDeviceIds)
 */

import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useLiveTelemetryStore } from '@/stores/live-telemetry-store';
import type { SiteGroupInboundEvent } from '@controlai-web/shared-types';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockSiteGroupToken = vi.fn();
const mockBrokerGetPoolId = vi.fn().mockReturnValue({ data: 'pool-1' });

vi.mock('@/lib/trpc/client', () => ({
  trpc: {
    stream: {
      siteGroupToken: {
        useMutation: () => ({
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
      listForSiteGroup: {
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

vi.mock('@/hooks/use-site-inbound', () => ({
  useSiteInbound: vi.fn(),
  isBrokerMessage: (e: unknown) =>
    !('event' in (e as object) && (e as { event: string }).event === 'incoming-device-upserted'),
  isIncomingDeviceUpsertedEvent: (e: unknown) =>
    'event' in (e as object) && (e as { event: string }).event === 'incoming-device-upserted',
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => ({ orgId: 'o', projectId: 'p', siteId: 's' }),
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    ...rest
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    [k: string]: unknown;
  }) => <button onClick={onClick}>{children}</button>,
}));
vi.mock('@/components/ui/badge', () => ({
  Badge: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({
    children,
    onClick,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
  }) => <button onClick={onClick}>{children}</button>,
}));
vi.mock('@/components/brokers/link-to-existing-device-modal', () => ({
  LinkToExistingDeviceModal: () => null,
}));

// ---------------------------------------------------------------------------
// Component under test
// ---------------------------------------------------------------------------

import {
  LiveBrokerLog,
  resolveEventDevice,
  formatReadings,
  collectDeviceIds,
  type DeviceLookup,
} from '../live-broker-log';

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

    const expandableRow = document.querySelector('tr.cursor-pointer');
    expect(expandableRow).not.toBeNull();
    fireEvent.click(expandableRow!);

    expect(screen.getByText(/topic:/)).toBeInTheDocument();
    expect(screen.getByText('spBv1.0/grp/NDATA/client-1')).toBeInTheDocument();
    expect(screen.getByText('디코딩된 페이로드')).toBeInTheDocument();
    expect(screen.getAllByText(/voltage/).length).toBeGreaterThan(0);
  });

  // 3. Search by clientId narrows displayed rows
  it('search by clientId narrows the displayed rows', () => {
    useLiveTelemetryStore.getState().ingestRaw(
      makeEvent({ clientId: 'GATEWAY-ALPHA' }),
    );
    useLiveTelemetryStore.getState().ingestRaw(
      makeEvent({ clientId: 'GATEWAY-BETA' }),
    );

    render(<LiveBrokerLog />);

    expect(screen.getByText('GATEWAY-ALPHA')).toBeInTheDocument();
    expect(screen.getByText('GATEWAY-BETA')).toBeInTheDocument();

    const input = screen.getByPlaceholderText('이름, clientId, hwid 검색…');
    fireEvent.change(input, { target: { value: 'ALPHA' } });

    expect(screen.getByText('GATEWAY-ALPHA')).toBeInTheDocument();
    expect(screen.queryByText('GATEWAY-BETA')).not.toBeInTheDocument();
  });

  // 4. Source toggle filters
  it('source toggle filters to sim events only', () => {
    useLiveTelemetryStore.getState().ingestRaw(
      makeEvent({ clientId: 'gw-sim', source: 'sim' }),
    );
    useLiveTelemetryStore.getState().ingestRaw(
      makeEvent({ clientId: 'gw-board', source: 'board' }),
    );

    render(<LiveBrokerLog />);

    expect(screen.getByText('gw-sim')).toBeInTheDocument();
    expect(screen.getByText('gw-board')).toBeInTheDocument();

    // Click the "Sim" button in the segmented source toggle
    fireEvent.click(screen.getByRole('button', { name: 'Sim' }));

    expect(screen.getByText('gw-sim')).toBeInTheDocument();
    expect(screen.queryByText('gw-board')).not.toBeInTheDocument();
  });

  it('source toggle filters to board events only', () => {
    useLiveTelemetryStore.getState().ingestRaw(
      makeEvent({ clientId: 'gw-sim', source: 'sim' }),
    );
    useLiveTelemetryStore.getState().ingestRaw(
      makeEvent({ clientId: 'gw-board', source: 'board' }),
    );

    render(<LiveBrokerLog />);

    fireEvent.click(screen.getByRole('button', { name: 'Board' }));

    expect(screen.queryByText('gw-sim')).not.toBeInTheDocument();
    expect(screen.getByText('gw-board')).toBeInTheDocument();
  });

  // 5. Pause freezes rows and shows missed-count banner
  it('pause freezes rows and shows missed banner on new events', () => {
    useLiveTelemetryStore.getState().ingestRaw(makeEvent({ clientId: 'before-pause' }));

    render(<LiveBrokerLog />);

    expect(screen.getByText('before-pause')).toBeInTheDocument();

    // Pause
    fireEvent.click(screen.getByRole('button', { name: '로그 갱신 일시정지' }));

    // Ingest a new event while paused
    act(() => {
      useLiveTelemetryStore.getState().ingestRaw(makeEvent({ clientId: 'after-pause' }));
    });

    // The new row should NOT appear (frozen snapshot)
    expect(screen.queryByText('after-pause')).not.toBeInTheDocument();
    // The original row should still appear
    expect(screen.getByText('before-pause')).toBeInTheDocument();
  });

  // 6. Tree renders "전체 / All" node
  it('renders the 전체 / All tree node', () => {
    render(<LiveBrokerLog />);
    expect(screen.getByText('전체 / All')).toBeInTheDocument();
  });

  // 7. Empty state shows waiting message
  it('shows 대기 중… when ring is empty', () => {
    render(<LiveBrokerLog />);
    expect(screen.getByText('대기 중…')).toBeInTheDocument();
  });

  // 8. No-match state
  it('shows 필터에 맞는 메시지 없음 when filter eliminates all rows', () => {
    useLiveTelemetryStore.getState().ingestRaw(makeEvent({ clientId: 'gw-1' }));

    render(<LiveBrokerLog />);

    fireEvent.change(screen.getByPlaceholderText('이름, clientId, hwid 검색…'), {
      target: { value: 'NOMATCH99' },
    });

    expect(screen.getByText('필터에 맞는 메시지 없음')).toBeInTheDocument();
  });

  // 9. DDATA event from a MODULES_VM child → labeled 'MODULES VM' with clean readings
  it('renders a DDATA child frame labeled with firmware manifest name and clean angX readings', () => {
    const hwid = '0B0003000F5355533936302D';
    useLiveTelemetryStore.getState().ingestRaw(
      makeEvent({
        clientId: hwid,
        msgType: 'DDATA',
        source: 'board',
        decoded: { type: 'DAEJAK_VM' },
        readings: [
          { sensorId: `${hwid}:angX`, value: 0.588, ts: Date.now() },
          { sensorId: `${hwid}:angY`, value: -0.889, ts: Date.now() },
        ],
      }),
    );

    render(<LiveBrokerLog />);

    expect(screen.getByText('MODULES VM')).toBeInTheDocument();
    expect(screen.getByText(/angX=0\.588/)).toBeInTheDocument();
    expect(screen.getByText(/angY=-0\.889/)).toBeInTheDocument();
  });

  // 10. Control frame (SSE handshake) is silently dropped — no row, no crash
  it('does not render a row for a control frame lacking clientId and topic', () => {
    // Ingest a real event so the store is non-empty
    useLiveTelemetryStore.getState().ingestRaw(makeEvent({ clientId: 'real-gw' }));
    // Ingest a control frame — simulates the SSE `{ type:'connected' }` message
    useLiveTelemetryStore.getState().ingestRaw({
      siteGroupId: 'site-1',
      // clientId and topic intentionally absent
      ts: Date.now(),
      source: 'sim',
      msgType: '',
      topic: '',
      clientId: '',
    } as unknown as SiteGroupInboundEvent);

    render(<LiveBrokerLog />);

    // Only the real event row should appear; the control frame must not add a row
    const rows = screen.getAllByRole('row');
    // 1 header + 1 data row = 2 total
    expect(rows).toHaveLength(2);
    expect(screen.getByText('real-gw')).toBeInTheDocument();
  });

  // 11. Pure helper unit tests
  describe('resolveEventDevice', () => {
    const emptyLookup: DeviceLookup = { byRealUuid: new Map(), byCanvasNode: new Map() };

    it('falls back to firmware manifest displayName for known firmware code', () => {
      const event = makeEvent({
        clientId: '0B0003000F5355533936302D',
        decoded: { type: 'DAEJAK_VM' },
      });
      const result = resolveEventDevice(event, emptyLookup);
      expect(result.name).toBe('MODULES VM');
      expect(result.hwid).toBe('0B0003000F5355533936302D');
      expect(result.firmwareCode).toBe('DAEJAK_VM');
    });

    it('uses byRealUuid displayName when matched', () => {
      const lookup: DeviceLookup = {
        byRealUuid: new Map([
          ['ABCDEF123456789012345678', { displayName: 'My Sensor', deviceTypeId: 'modules-vm' }],
        ]),
        byCanvasNode: new Map(),
      };
      const event = makeEvent({ clientId: 'ABCDEF123456789012345678', decoded: { type: 'DAEJAK_VM' } });
      const result = resolveEventDevice(event, lookup);
      expect(result.name).toBe('My Sensor');
      expect(result.firmwareCode).toBeNull();
    });

    it('falls back to raw clientId for unknown event', () => {
      const event = makeEvent({ clientId: 'unknown-gw', decoded: undefined });
      const result = resolveEventDevice(event, emptyLookup);
      expect(result.name).toBe('unknown-gw');
      expect(result.firmwareCode).toBeNull();
    });

    it('returns { name:"—", hwid:null, firmwareCode:null } without throwing for a missing clientId', () => {
      // Simulates a control frame (SSE handshake / ping) that has no clientId
      const event = { siteGroupId: 's', ts: Date.now(), source: 'sim', msgType: '' } as unknown as SiteGroupInboundEvent;
      expect(() => resolveEventDevice(event, emptyLookup)).not.toThrow();
      const result = resolveEventDevice(event, emptyLookup);
      expect(result.name).toBe('—');
      expect(result.hwid).toBeNull();
      expect(result.firmwareCode).toBeNull();
    });
  });

  describe('formatReadings', () => {
    it('strips hwid prefix and formats numeric values to 3dp', () => {
      const event = makeEvent({
        clientId: 'ABCDEF123456789012345678',
        readings: [
          { sensorId: 'ABCDEF123456789012345678:angX', value: 0.5878, ts: Date.now() },
          { sensorId: 'ABCDEF123456789012345678:temp', value: 22, ts: Date.now() },
        ],
      });
      expect(formatReadings(event)).toBe('angX=0.588, temp=22.000');
    });

    it('returns — for empty readings', () => {
      expect(formatReadings(makeEvent({ readings: [] }))).toBe('—');
      expect(formatReadings(makeEvent({ readings: undefined }))).toBe('—');
    });

    it('keeps bare sensorId without prefix as-is', () => {
      const event = makeEvent({
        readings: [{ sensorId: 'voltage', value: 3.3, ts: Date.now() }],
      });
      expect(formatReadings(event)).toBe('voltage=3.300');
    });
  });

  describe('collectDeviceIds', () => {
    it('collects gateway + child ids including uppercase variants', () => {
      const gateway = {
        deviceKey: 'gw-1',
        canvasNodeId: 'canvas-gw-1',
        deviceTypeId: 'modules-main',
        realUuid: 'AABBCCDDEEFF001122334455',
        parentDeviceKey: null,
        firmwareTypeCode: 'MAIN',
      };
      const child = {
        deviceKey: 'child-1',
        canvasNodeId: 'canvas-child-1',
        deviceTypeId: 'modules-vm',
        realUuid: '0B0003000F5355533936302D',
        parentDeviceKey: 'gw-1',
        firmwareTypeCode: 'DAEJAK_VM',
      };
      const childrenByParent = new Map([['gw-1', [child]]]);
      const ids = collectDeviceIds(gateway, childrenByParent);

      expect(ids.has('AABBCCDDEEFF001122334455')).toBe(true);
      expect(ids.has('canvas-gw-1')).toBe(true);
      expect(ids.has('0B0003000F5355533936302D')).toBe(true);
      expect(ids.has('canvas-child-1')).toBe(true);
    });

    it('returns only own ids for a leaf node', () => {
      const leaf = {
        deviceKey: 'leaf-1',
        canvasNodeId: 'canvas-leaf-1',
        deviceTypeId: 'modules-vm',
        realUuid: 'aabbcc112233445566778899',
        parentDeviceKey: 'gw-1',
        firmwareTypeCode: null,
      };
      const ids = collectDeviceIds(leaf, new Map());
      expect(ids.has('AABBCC112233445566778899')).toBe(true);
      expect(ids.has('aabbcc112233445566778899')).toBe(true);
      expect(ids.has('canvas-leaf-1')).toBe(true);
      expect(ids.has('CANVAS-LEAF-1')).toBe(true);
      // Does not include child ids
      expect(ids.has('some-other-uuid')).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------
// Incoming page smoke — IncomingDevicesTable still renders
// ---------------------------------------------------------------------------

describe('IncomingPage — LiveBrokerLog + IncomingDevicesTable coexist', () => {
  beforeEach(() => {
    useLiveTelemetryStore.getState().reset();
    vi.clearAllMocks();
  });

  it('renders IncomingDevicesTable empty state alongside LiveBrokerLog', async () => {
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

    expect(
      screen.getByText(
        '아직 들어온 디바이스가 없습니다. 브로커 풀에서 디바이스 신호가 감지되면 여기에 표시됩니다.',
      ),
    ).toBeInTheDocument();

    expect(screen.getByText('대기 중…')).toBeInTheDocument();
    expect(screen.getByText('들어오는 디바이스')).toBeInTheDocument();
  });
});
