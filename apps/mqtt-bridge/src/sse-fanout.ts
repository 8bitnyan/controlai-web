import { EventEmitter } from 'events';

export type SseMessageHandler = (message: string) => void;

/**
 * In-process EventEmitter-based SSE fanout.
 * One MQTT subscriber per pool fans out to N SSE clients.
 */
class SseFanout extends EventEmitter {
  /** Map<poolId, Set<handler>> — tracks subscriber counts per pool */
  private readonly poolSubscribers = new Map<string, Set<SseMessageHandler>>();

  subscribe(poolId: string, handler: SseMessageHandler): void {
    if (!this.poolSubscribers.has(poolId)) {
      this.poolSubscribers.set(poolId, new Set());
    }
    this.poolSubscribers.get(poolId)!.add(handler);
    this.on(`msg:${poolId}`, handler);
  }

  unsubscribe(poolId: string, handler: SseMessageHandler): void {
    this.off(`msg:${poolId}`, handler);
    const set = this.poolSubscribers.get(poolId);
    if (set) {
      set.delete(handler);
      if (set.size === 0) {
        this.poolSubscribers.delete(poolId);
      }
    }
  }

  emit(poolId: string, message: string): boolean;
  emit(eventName: string | symbol, ...args: unknown[]): boolean;
  emit(poolIdOrEvent: string | symbol, ...args: unknown[]): boolean {
    if (typeof poolIdOrEvent === 'string' && !poolIdOrEvent.startsWith('msg:')) {
      return super.emit(`msg:${poolIdOrEvent}`, args[0]);
    }
    return super.emit(poolIdOrEvent, ...args);
  }

  emitIncomingDeviceUpserted(poolId: string, incomingId: string): boolean {
    const event = {
      event: 'incoming-device-upserted',
      incomingId,
    } as const;

    return this.emit(poolId, JSON.stringify(event));
  }

  /** Number of SSE clients subscribed to a pool */
  subscriberCount(poolId: string): number {
    return this.poolSubscribers.get(poolId)?.size ?? 0;
  }

  /** All pools with at least 1 subscriber */
  activePoolIds(): string[] {
    return [...this.poolSubscribers.keys()];
  }
}

export const sseFanout = new SseFanout();
sseFanout.setMaxListeners(200); // up to 200 concurrent SSE clients
