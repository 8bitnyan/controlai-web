import { getActiveSiteCount } from './mqtt-manager';
import { sseFanout } from './sse-fanout';

export interface HealthResponse {
  status: 'ok';
  activeSites: number;
  totalSubscribers: number;
}

export function getHealthStatus(): HealthResponse {
  const activePoolIds = sseFanout.activePoolIds();
  const totalSubscribers = activePoolIds.reduce<number>(
    (sum, poolId) => sum + sseFanout.subscriberCount(poolId),
    0,
  );

  return {
    status: 'ok',
    activeSites: getActiveSiteCount(),
    totalSubscribers,
  };
}
