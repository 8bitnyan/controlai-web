import { z } from 'zod';

export const SseBrokerMessageSchema = z.object({
  poolId: z.string(),
  topic: z.string(),
  payload: z.unknown(),
  timestamp: z.string(),
  parseError: z.string().optional(),
});
export type SseBrokerMessage = z.infer<typeof SseBrokerMessageSchema>;

export const SseIncomingDeviceUpsertedEventSchema = z.object({
  event: z.literal('incoming-device-upserted'),
  incomingId: z.string(),
});
export type SseIncomingDeviceUpsertedEvent = z.infer<typeof SseIncomingDeviceUpsertedEventSchema>;
