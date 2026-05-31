import { describe, expect, it } from 'vitest';

import { sseFanout } from '../sse-fanout';

describe('sseFanout', () => {
  it('subscribe + emit calls handler', () => {
    const poolId = 'pool-subscribe-emit';
    const received: string[] = [];
    const handler = (message: string) => received.push(message);

    sseFanout.subscribe(poolId, handler);
    sseFanout.emit(poolId, 'hello');

    expect(received).toEqual(['hello']);

    sseFanout.unsubscribe(poolId, handler);
  });

  it('unsubscribe stops delivery', () => {
    const poolId = 'pool-unsubscribe';
    const received: string[] = [];
    const handler = (message: string) => received.push(message);

    sseFanout.subscribe(poolId, handler);
    sseFanout.unsubscribe(poolId, handler);
    sseFanout.emit(poolId, 'hello');

    expect(received).toEqual([]);
  });

  it('subscriberCount returns count', () => {
    const poolId = 'pool-count';
    const h1 = () => undefined;
    const h2 = () => undefined;

    sseFanout.subscribe(poolId, h1);
    sseFanout.subscribe(poolId, h2);

    expect(sseFanout.subscriberCount(poolId)).toBe(2);

    sseFanout.unsubscribe(poolId, h1);
    sseFanout.unsubscribe(poolId, h2);
  });

  it('two subscribers on same pool both receive', () => {
    const poolId = 'pool-two-subs';
    const receivedA: string[] = [];
    const receivedB: string[] = [];
    const a = (message: string) => receivedA.push(message);
    const b = (message: string) => receivedB.push(message);

    sseFanout.subscribe(poolId, a);
    sseFanout.subscribe(poolId, b);
    sseFanout.emit(poolId, 'shared-message');

    expect(receivedA).toEqual(['shared-message']);
    expect(receivedB).toEqual(['shared-message']);

    sseFanout.unsubscribe(poolId, a);
    sseFanout.unsubscribe(poolId, b);
  });

  it('emitIncomingDeviceUpserted delivers JSON envelope', () => {
    const poolId = 'pool-upsert-event';
    const received: string[] = [];
    const handler = (message: string) => received.push(message);

    sseFanout.subscribe(poolId, handler);
    sseFanout.emitIncomingDeviceUpserted(poolId, 'inc-1');

    expect(received).toEqual([
      JSON.stringify({ event: 'incoming-device-upserted', incomingId: 'inc-1' }),
    ]);

    sseFanout.unsubscribe(poolId, handler);
  });

  it('activePoolIds lists poolIds with subscribers', () => {
    const poolA = 'pool-active-a';
    const poolB = 'pool-active-b';
    const h1 = () => undefined;
    const h2 = () => undefined;

    sseFanout.subscribe(poolA, h1);
    sseFanout.subscribe(poolB, h2);

    expect(sseFanout.activePoolIds().sort()).toEqual([poolA, poolB].sort());

    sseFanout.unsubscribe(poolA, h1);
    sseFanout.unsubscribe(poolB, h2);
  });
});
