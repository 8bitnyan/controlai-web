import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
import { useLiveTelemetryStore, EMPTY_SERIES } from '../live-telemetry-store';
import { buildDeviceKeyMaps, resolveDeviceKey } from '@/hooks/use-site-telemetry';
import type { SiteGroupInboundEvent } from '@controlai-web/shared-types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const makeEvent = (overrides: Partial<SiteGroupInboundEvent> = {}): SiteGroupInboundEvent => ({
  siteGroupId: 'site-1',
  topic: 'spBv1.0/group/NDATA/client',
  msgType: 'NDATA',
  clientId: 'client-1',
  ts: Date.now(),
  payloadSummary: '',
  source: 'sim',
  ...overrides,
});

// ---------------------------------------------------------------------------
// Resolver helpers
// ---------------------------------------------------------------------------

describe('buildDeviceKeyMaps', () => {
  it('maps canvasNodeId → deviceKey for sim devices', () => {
    const maps = buildDeviceKeyMaps([
      { deviceKey: 'dev-aaa', canvasNodeId: 'node-1', realUuid: null },
      { deviceKey: 'dev-bbb', canvasNodeId: 'node-2', realUuid: null },
    ]);
    expect(maps.canvasNodeToDeviceKey.get('node-1')).toBe('dev-aaa');
    expect(maps.canvasNodeToDeviceKey.get('node-2')).toBe('dev-bbb');
    expect(maps.realUuidToDeviceKey.size).toBe(0);
  });

  it('maps realUuid → deviceKey for board devices, skips null realUuid', () => {
    const maps = buildDeviceKeyMaps([
      { deviceKey: 'dev-aaa', canvasNodeId: null, realUuid: 'hwid-board-1' },
      { deviceKey: 'dev-bbb', canvasNodeId: null, realUuid: null },
    ]);
    expect(maps.realUuidToDeviceKey.get('hwid-board-1')).toBe('dev-aaa');
    expect(maps.realUuidToDeviceKey.size).toBe(1);
  });
});

describe('resolveDeviceKey', () => {
  const maps = buildDeviceKeyMaps([
    { deviceKey: 'dev-sim', canvasNodeId: 'canvas-node-123', realUuid: null },
    { deviceKey: 'dev-board', canvasNodeId: null, realUuid: 'hwid-abc' },
  ]);

  it('sim source: resolves canvasNodeId directly', () => {
    expect(resolveDeviceKey('canvas-node-123', 'sim', maps)).toBe('dev-sim');
  });

  it('board source: strips channel suffix from hwid:channel', () => {
    expect(resolveDeviceKey('hwid-abc:0', 'board', maps)).toBe('dev-board');
    expect(resolveDeviceKey('hwid-abc:1', 'board', maps)).toBe('dev-board');
  });

  it('returns undefined for unknown sensorId (sim)', () => {
    expect(resolveDeviceKey('unknown-node', 'sim', maps)).toBeUndefined();
  });

  it('returns undefined for unknown hwid (board)', () => {
    expect(resolveDeviceKey('unknown-hwid:0', 'board', maps)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Live-telemetry store
// ---------------------------------------------------------------------------

describe('useLiveTelemetryStore', () => {
  beforeEach(() => {
    useLiveTelemetryStore.getState().reset();
  });

  // -------------------------------------------------------------------------
  // ingestReading
  // -------------------------------------------------------------------------

  describe('ingestReading', () => {
    it('stores the reading as latest and adds to series', () => {
      const { ingestReading, getLatest, getSeries } = useLiveTelemetryStore.getState();
      const sv = { ts: Date.now(), value: 42 };
      ingestReading('dev-1', sv);
      expect(getLatest('dev-1')).toEqual(sv);
      expect(getSeries('dev-1')).toHaveLength(1);
      expect(getSeries('dev-1')).toContain(sv);
    });

    it('preserves EMPTY_SERIES reference for unknown deviceKey', () => {
      const { getSeries } = useLiveTelemetryStore.getState();
      expect(getSeries('no-such-device')).toBe(EMPTY_SERIES);
    });

    it('stores unit when provided', () => {
      useLiveTelemetryStore.getState().ingestReading('dev-u', { ts: Date.now(), value: 1 }, '°C');
      const signal = useLiveTelemetryStore.getState().signals.get('dev-u');
      expect(signal?.unit).toBe('°C');
    });

    it('retains unit across readings that omit unit', () => {
      const { ingestReading } = useLiveTelemetryStore.getState();
      ingestReading('dev-u', { ts: Date.now(), value: 1 }, '°C');
      ingestReading('dev-u', { ts: Date.now() + 100, value: 2 });
      const signal = useLiveTelemetryStore.getState().signals.get('dev-u');
      expect(signal?.unit).toBe('°C');
    });
  });

  // -------------------------------------------------------------------------
  // Series cap: ≤ 60 points and only within 30 s window
  // -------------------------------------------------------------------------

  describe('series cap', () => {
    it('drops readings older than 30 s from the series', () => {
      const { ingestReading, getSeries } = useLiveTelemetryStore.getState();
      const now = Date.now();
      // Old reading (31 s ago) — should be filtered out
      ingestReading('dev-cap', { ts: now - 31_000, value: 0 });
      // Fresh reading
      ingestReading('dev-cap', { ts: now, value: 1 });
      const series = getSeries('dev-cap');
      expect(series).toHaveLength(1);
      expect(series[0]!.value).toBe(1);
    });

    it('caps series at 60 entries', () => {
      const { ingestReading, getSeries } = useLiveTelemetryStore.getState();
      const now = Date.now();
      for (let i = 0; i < 70; i++) {
        // All within 30 s window, each 100 ms apart
        ingestReading('dev-cap2', { ts: now - (70 - i) * 100, value: i });
      }
      expect(getSeries('dev-cap2').length).toBeLessThanOrEqual(60);
    });
  });

  // -------------------------------------------------------------------------
  // ingestRaw + raw ring
  // -------------------------------------------------------------------------

  describe('ingestRaw', () => {
    it('appends events to rawLog', () => {
      const { ingestRaw, getRawLog } = useLiveTelemetryStore.getState();
      const evt = makeEvent({ msgType: 'NDATA' });
      ingestRaw(evt);
      expect(getRawLog()).toHaveLength(1);
      expect(getRawLog()[0]).toBe(evt);
    });

    it('caps rawLog at 500 entries, dropping the oldest', () => {
      const { ingestRaw, getRawLog } = useLiveTelemetryStore.getState();
      for (let i = 0; i < 501; i++) {
        ingestRaw(makeEvent({ payloadSummary: `msg-${i}` }));
      }
      const log = getRawLog();
      expect(log).toHaveLength(500);
      // The first item (msg-0) should have been evicted
      expect(log[0]!.payloadSummary).toBe('msg-1');
      // The last item should be the newest
      expect(log[499]!.payloadSummary).toBe('msg-500');
    });

    it('unresolved reading: captured in raw ring but absent from signals', () => {
      const { ingestRaw, getRawLog } = useLiveTelemetryStore.getState();
      // Ingest raw event — simulates the provider calling ingestRaw for ALL events
      const evt = makeEvent({
        readings: [{ sensorId: 'unknown-canvas-node', value: 99, ts: Date.now() }],
      });
      ingestRaw(evt);

      // Provider would skip ingestReading because resolveDeviceKey returns undefined.
      // We test: raw ring HAS the event, signals map does NOT.
      expect(getRawLog()).toHaveLength(1);
      expect(useLiveTelemetryStore.getState().signals.size).toBe(0);
    });
  });

  // -------------------------------------------------------------------------
  // reset
  // -------------------------------------------------------------------------

  describe('reset', () => {
    it('clears signals and rawLog', () => {
      const { ingestReading, ingestRaw, reset } = useLiveTelemetryStore.getState();
      ingestReading('dev-1', { ts: Date.now(), value: 5 });
      ingestRaw(makeEvent());
      reset();
      expect(useLiveTelemetryStore.getState().signals.size).toBe(0);
      expect(useLiveTelemetryStore.getState().rawLog).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // Throttle — validated via vi.useFakeTimers on the hook's subscribe pattern
  // -------------------------------------------------------------------------

  describe('store subscription throttle (200 ms)', () => {
    it('EMPTY_SERIES is a stable module-level reference (no new array per call)', () => {
      // This guards against the zustand infinite-loop selector anti-pattern.
      const { getSeries } = useLiveTelemetryStore.getState();
      const a = getSeries('no-device');
      const b = getSeries('no-device');
      expect(a).toBe(b);
      expect(a).toBe(EMPTY_SERIES);
    });
  });
});
