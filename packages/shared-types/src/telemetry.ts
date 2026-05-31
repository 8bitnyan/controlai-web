export interface SiteGroupInboundEvent {
  siteGroupId: string;
  topic: string;
  msgType: 'NBIRTH' | 'NDATA' | 'NDEATH' | string;
  clientId: string;
  ts: number;
  payloadSummary: string;
  readings?: Array<{ sensorId: string; value: number; ts: number }>;
  /**
   * Piggybacked downstream-bus children (e.g. RS-485 sensors with type=DAEJAK_VM).
   * Surfaced verbatim from the board firmware payload; shape is firmware-defined.
   */
  children?: Array<Record<string, unknown>>;
  /** Full decoded payload, for debug rendering in the live broker log. */
  decoded?: Record<string, unknown>;
  source: 'sim' | 'board';
}

export type SiteInboundEvent = SiteGroupInboundEvent;
