import type { GatewayDTO as SharedGatewayDTO, SensorConfig as SharedSensorConfig } from '@controlai-web/shared-types';

// siteGroup token preserved for wire-compat — see openspec/changes/restructure-site-hierarchy/design.md Decision 6

export type GatewayDTO = SharedGatewayDTO;

export interface SensorConfig extends SharedSensorConfig {
  deviceTypeId?: string;
  label?: string;
  pattern?: 'tilt' | 'vibration' | 'crack-encoder' | 'noise-meter' | 'vibrating-wire' | 'random-walk' | 'random' | 'sine';
  chainLength?: number;
  tiltDriftRate?: number;
  vibrationAmplitude?: number;
  vibrationFrequency?: number;
  burstRate?: number;
  noiseFloor?: number;
  noisePeak?: number;
  vwDriftRate?: number;
  vwDampingRatio?: number;
  vwResonanceAmplitude?: number;
}

export interface InboundEvent {
  siteGroupId: string;
  topic: string;
  msgType: 'NBIRTH' | 'NDATA' | 'NDEATH' | string;
  clientId: string;
  ts: number;
  payloadSummary: string;
  readings?: Array<{ sensorId: string; value: number; ts: number }>;
  /**
   * Piggybacked downstream-bus children (e.g. RS-485 sensors with type=DAEJAK_VM).
   * Shape is firmware-defined — surfaced as-is for the UI to render.
   */
  children?: Array<Record<string, unknown>>;
  /** Full decoded CBOR payload, surfaced for inspection / debug rendering. */
  decoded?: Record<string, unknown>;
  source: 'sim' | 'board';
}
