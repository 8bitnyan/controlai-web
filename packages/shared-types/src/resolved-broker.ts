import type { BrokerKind, IngestDirection, RetentionPeriod, ThroughputTier } from './enums';

export type ResolvedBroker = {
  // identity (resolved from root broker via parentBrokerId chain; null if not yet provisioned)
  endpoint: string | null;
  mqttCert: string | null;
  mqttKey: string | null;
  mqttCa: string | null;
  controlaiTenantId: string | null;
  controlaiSiteId: string | null;
  tlsServername: string | null;
  // meta (from leaf, falling back to root)
  brokerKind: BrokerKind;
  ingestDirection: IngestDirection;
  throughputTier: ThroughputTier;
  retentionPeriod: RetentionPeriod;
  name: string;
  // identity-of-self for caller-side keying / UI
  id: string;
  siteId: string;
  isDefault: boolean;
  isSystemRoot: boolean;
  parentBrokerId: string | null;
  canvasNodeId: string | null;
  // derived UI flag — true iff effective mqttCert is present
  hasMqttCert: boolean;
  // brokerId chosen by the fallback chain (== poolId)
  identitySourceBrokerId: string;
};
