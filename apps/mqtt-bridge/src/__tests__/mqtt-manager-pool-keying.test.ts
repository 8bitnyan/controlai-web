import { beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (...args: any[]) => void>();
const mockClient = {
  on: vi.fn((event: string, cb: (...args: any[]) => void) => {
    handlers.set(event, cb);
  }),
  subscribe: vi.fn((_topic: string, _opts: any, cb: (err?: Error) => void) => cb()),
  reconnect: vi.fn(),
  end: vi.fn(),
};

const connect = vi.fn(() => mockClient as any);
const emit = vi.fn();
const subscriberCount = vi.fn();
const writeMessage = vi.fn();
const getPoolId = vi.fn();

vi.mock('mqtt', () => ({ default: { connect } }));
vi.mock('../sse-fanout', () => ({ sseFanout: { emit, subscriberCount } }));
vi.mock('../redis-writer', () => ({ writeMessage }));
vi.mock('@controlai-web/api', () => ({ getPoolId }));

describe('mqtt-manager pool keying', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.clearAllMocks();
    handlers.clear();
  });

  it('reuses one mqtt connection for sibling leaves in same pool', async () => {
    const { ensureSiteClient, getActiveSiteCount } = await import('../mqtt-manager');
    getPoolId.mockResolvedValue('pool-1');

    await ensureSiteClient('L1', { url: 'mqtt://x' });
    await ensureSiteClient('L2', { url: 'mqtt://x' });

    expect(connect).toHaveBeenCalledTimes(1);
    expect(getActiveSiteCount()).toBe(1);
  });

  it('closes only after last subscriber leaves and idle timeout elapses', async () => {
    const { ensureSiteClient, onSseClientDisconnected, getActiveSiteCount } = await import('../mqtt-manager');
    getPoolId.mockResolvedValue('pool-1');

    await ensureSiteClient('L1', { url: 'mqtt://x' });
    await ensureSiteClient('L2', { url: 'mqtt://x' });

    subscriberCount.mockReturnValueOnce(1);
    await onSseClientDisconnected('L1');
    expect(mockClient.end).not.toHaveBeenCalled();

    subscriberCount.mockReturnValueOnce(0).mockReturnValueOnce(0);
    await onSseClientDisconnected('L2');
    vi.advanceTimersByTime(60_000);

    expect(mockClient.end).toHaveBeenCalledOnce();
    expect(getActiveSiteCount()).toBe(0);
  });

  it('creates a second connection for forked broker pool', async () => {
    const { ensureSiteClient, getActiveSiteCount } = await import('../mqtt-manager');
    getPoolId.mockResolvedValueOnce('pool-1').mockResolvedValueOnce('pool-2');

    await ensureSiteClient('L1', { url: 'mqtt://x' });
    await ensureSiteClient('forked', { url: 'mqtt://x' });

    expect(connect).toHaveBeenCalledTimes(2);
    expect(getActiveSiteCount()).toBe(2);
  });

  it('emits envelope with poolId and without siteId/nodeId', async () => {
    const { ensureSiteClient } = await import('../mqtt-manager');
    getPoolId.mockResolvedValue('pool-1');
    await ensureSiteClient('L1', { url: 'mqtt://x' });

    const onMessage = handlers.get('message');
    expect(onMessage).toBeDefined();
    onMessage?.('plain/topic', Buffer.from('{"ok":true}'));

    const payload = JSON.parse(emit.mock.calls[0][1]);
    expect(payload.poolId).toBe('pool-1');
    expect(payload.topic).toBe('plain/topic');
    expect(payload.payload).toEqual({ ok: true });
    expect(typeof payload.timestamp).toBe('string');
    expect(payload.siteId).toBeUndefined();
    expect(payload.nodeId).toBeUndefined();
  });
});
