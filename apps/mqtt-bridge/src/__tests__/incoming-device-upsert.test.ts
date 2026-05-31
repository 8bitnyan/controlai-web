import { beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (...args: any[]) => void>();
const mockClient = {
  on: vi.fn((event: string, cb: (...args: any[]) => void) => handlers.set(event, cb)),
  subscribe: vi.fn((_topic: string, _opts: any, cb: (err?: Error) => void) => cb()),
  reconnect: vi.fn(),
  end: vi.fn(),
};

const connect = vi.fn(() => mockClient as any);
const emit = vi.fn();
const emitIncomingDeviceUpserted = vi.fn();
const subscriberCount = vi.fn(() => 0);
const writeMessage = vi.fn();
const getPoolId = vi.fn();
const descendantsOfPool = vi.fn();

const prisma = {
  gateway: { findFirst: vi.fn() },
  device: { findFirst: vi.fn(), update: vi.fn() },
  incomingDevice: { upsert: vi.fn() },
};

vi.mock('mqtt', () => ({ default: { connect } }));
vi.mock('../sse-fanout', () => ({ sseFanout: { emit, emitIncomingDeviceUpserted, subscriberCount } }));
vi.mock('../redis-writer', () => ({ writeMessage }));
vi.mock('@controlai-web/api', () => ({ getPoolId, descendantsOfPool }));
vi.mock('@controlai-web/db', () => ({ prisma }));
vi.mock('@prisma/client', () => ({ IncomingDeviceStatus: { NEW: 'NEW' } }));

describe('incoming device upsert ingestion', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    vi.resetModules();
    vi.clearAllMocks();
    handlers.clear();
    getPoolId.mockResolvedValue('pool-1');
    descendantsOfPool.mockResolvedValue(['pool-1', 'leaf-1']);
    prisma.gateway.findFirst.mockResolvedValue(null);
    prisma.device.findFirst.mockResolvedValue(null);
    prisma.incomingDevice.upsert.mockResolvedValue({ id: 'incoming-1' });
  });

  async function setupAndSend(topic: string, payload: unknown = { ok: true }) {
    const { ensureSiteClient } = await import('../mqtt-manager');
    await ensureSiteClient('site-1', { url: 'mqtt://x' });
    const onMessage = handlers.get('message');
    expect(onMessage).toBeDefined();
    await onMessage?.(topic, Buffer.from(JSON.stringify(payload)));
    await vi.runAllTicks();
    await Promise.resolve();
  }

  it('NBIRTH unknown hwid upserts NEW and emits sidecar', async () => {
    await setupAndSend('modules/a/NBIRTH/hw-1');
    expect(prisma.incomingDevice.upsert).toHaveBeenCalledOnce();
    expect(prisma.incomingDevice.upsert.mock.calls[0][0].create.status).toBe('NEW');
    expect(emitIncomingDeviceUpserted).toHaveBeenCalledWith('pool-1', 'incoming-1');
  });

  it('NDATA unknown hwid upserts NEW and emits sidecar', async () => {
    await setupAndSend('modules/a/NDATA/hw-2');
    expect(prisma.incomingDevice.upsert).toHaveBeenCalledOnce();
    expect(prisma.incomingDevice.upsert.mock.calls[0][0].create.status).toBe('NEW');
    expect(emitIncomingDeviceUpserted).toHaveBeenCalledWith('pool-1', 'incoming-1');
  });

  it('NDEATH unknown hwid upserts NEW and emits sidecar', async () => {
    await setupAndSend('modules/a/NDEATH/hw-3');
    expect(prisma.incomingDevice.upsert).toHaveBeenCalledOnce();
    expect(prisma.incomingDevice.upsert.mock.calls[0][0].create.status).toBe('NEW');
    expect(emitIncomingDeviceUpserted).toHaveBeenCalledWith('pool-1', 'incoming-1');
  });

  it('skips upsert when existing device.realUuid exists in pool', async () => {
    prisma.device.findFirst.mockResolvedValueOnce({ deviceKey: 'd1' });
    await setupAndSend('modules/a/NDATA/hw-4');
    expect(prisma.incomingDevice.upsert).not.toHaveBeenCalled();
  });

  it('throttles repeat NDATA within 30s', async () => {
    await setupAndSend('modules/a/NDATA/hw-5');
    await setupAndSend('modules/a/NDATA/hw-5');
    expect(prisma.incomingDevice.upsert).toHaveBeenCalledTimes(1);
  });

  it('allows repeat NDATA after 30s+', async () => {
    await setupAndSend('modules/a/NDATA/hw-6');
    vi.advanceTimersByTime(30_001);
    await setupAndSend('modules/a/NDATA/hw-6');
    expect(prisma.incomingDevice.upsert).toHaveBeenCalledTimes(2);
  });

  it('truncates payload snippet over 2KB', async () => {
    await setupAndSend('modules/a/NDATA/hw-7', { data: 'x'.repeat(3000) });
    const arg = prisma.incomingDevice.upsert.mock.calls[0][0];
    expect(arg.create.lastPayloadSnippet._truncated).toBe(true);
    expect(arg.create.lastPayloadSnippet.preview.length).toBeLessThanOrEqual(2048);
  });

  it('emits sidecar exactly once per successful upsert with row id', async () => {
    prisma.incomingDevice.upsert.mockResolvedValueOnce({ id: 'incoming-A' }).mockResolvedValueOnce({ id: 'incoming-B' });
    await setupAndSend('modules/a/NDATA/hw-8');
    vi.advanceTimersByTime(30_001);
    await setupAndSend('modules/a/NDATA/hw-8');
    expect(prisma.incomingDevice.upsert).toHaveBeenCalledTimes(2);
    expect(emitIncomingDeviceUpserted).toHaveBeenCalledTimes(2);
    expect(emitIncomingDeviceUpserted).toHaveBeenNthCalledWith(1, 'pool-1', 'incoming-A');
    expect(emitIncomingDeviceUpserted).toHaveBeenNthCalledWith(2, 'pool-1', 'incoming-B');
  });
});
