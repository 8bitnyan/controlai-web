export type NodeStatus = 'UNKNOWN' | 'HEALTHY' | 'DEGRADED' | 'UNREACHABLE';

/** @deprecated Compatibility shim for legacy consumers. */
export type NodeType = 'sensor' | 'gateway' | 'broker' | 'ingest' | 'timescaledb' | 'monitoring';

/** @deprecated Compatibility shim for legacy consumers. */
export type NodeData = {
  type: string;
  label?: string;
  status: NodeStatus;
  msgPerSec?: number;
  [key: string]: any;
};

/** @deprecated Compatibility shim for legacy consumers. */
export type BrokerData = NodeData & {
  kind?: 'mosquitto' | 'emqx';
  throughput?: 'low' | 'mid';
};
