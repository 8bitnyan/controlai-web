'use client';

import { useEffect, useRef } from 'react';
import { trpc } from '@/lib/trpc/client';
import type { SiteGroupInboundEvent, SseBrokerMessage, SseIncomingDeviceUpsertedEvent } from '@controlai-web/shared-types';

export type SiteInboundEvent =
  | (SseBrokerMessage & {
      siteGroupId: string;
      clientId?: string;
      source?: string;
      ts?: number;
      payloadSummary?: string;
      readings?: Array<{ sensorId: string; value: number; ts?: number }>;
    })
  | SseIncomingDeviceUpsertedEvent
  | SiteGroupInboundEvent;

export function isBrokerMessage(e: SiteInboundEvent): e is SseBrokerMessage & { siteGroupId: string } {
  return !('event' in e && e.event === 'incoming-device-upserted');
}

export function isIncomingDeviceUpsertedEvent(e: SiteInboundEvent): e is SseIncomingDeviceUpsertedEvent {
  return 'event' in e && e.event === 'incoming-device-upserted';
}

export function useSiteInbound({ orgId, siteGroupId, enabled = true, onMessage, onStatusChange }: { orgId: string; siteGroupId: string; enabled?: boolean; onMessage?: (msg: SiteInboundEvent) => void; onStatusChange?: (s: 'disconnected' | 'connecting' | 'connected' | 'error') => void }) {
  const esRef = useRef<EventSource | null>(null);
  const reconnectDelayRef = useRef(1000);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokenMutation = trpc.stream.siteGroupToken.useMutation({
    onSuccess: ({ token, streamUrl }) => {
      esRef.current?.close();
      onStatusChange?.('connecting');
      const es = new EventSource(`${streamUrl}?token=${encodeURIComponent(token)}`);
      esRef.current = es;
      es.onopen = () => { reconnectDelayRef.current = 1000; onStatusChange?.('connected'); };
      es.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as SseBrokerMessage | SseIncomingDeviceUpsertedEvent;
          if ('event' in parsed && parsed.event === 'incoming-device-upserted') {
            onMessage?.(parsed);
            return;
          }
          const brokerMessage = parsed as SseBrokerMessage & { siteGroupId?: string };
          // Simulator inbound events already carry `siteGroupId` (+ `readings`);
          // mqtt-bridge events carry `poolId`. Accept either so both transports work.
          onMessage?.({ ...brokerMessage, siteGroupId: brokerMessage.siteGroupId ?? brokerMessage.poolId });
        } catch {}
      };
      es.onerror = () => {
        onStatusChange?.('error');
        es.close();
        const delay = reconnectDelayRef.current;
        reconnectDelayRef.current = Math.min(delay * 2, 30_000);
        reconnectTimerRef.current = setTimeout(() => tokenMutation.mutate({ orgId, siteGroupId }), delay);
      };
    },
  });
  useEffect(() => {
    if (!enabled || !siteGroupId) return;
    tokenMutation.mutate({ orgId, siteGroupId });
    return () => { esRef.current?.close(); if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current); onStatusChange?.('disconnected'); };
  }, [enabled, orgId, siteGroupId]);
}
