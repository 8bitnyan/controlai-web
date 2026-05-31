import mqtt, { type MqttClient } from 'mqtt';
import { checkServerIdentity as tlsCheckServerIdentity } from 'node:tls';
import { decode as cborDecode } from 'cbor-x';
import { descendantsOfPool, getPoolId } from '@controlai-web/api';
import { prisma } from '@controlai-web/db';
import { sseFanout } from './sse-fanout';
import { writeMessage } from './redis-writer';

interface PoolClientState {
  client: MqttClient;
  idleTimer: ReturnType<typeof setTimeout> | null;
  reconnectDelay: number;
  poolDescendants: string[] | null;
}

const IDLE_TIMEOUT_MS = 60_000;
const MIN_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;
const LAST_SEEN_THROTTLE_MS = 30_000;
const INCOMING_UPSERT_THROTTLE_MS = 30_000;
const PAYLOAD_SNIPPET_MAX_LENGTH = 2048;
const MODULES_NBIRTH_TOPIC_RE = /^modules\/[^/]+\/NBIRTH\/([^/]+)$/;
const MODULES_NDATA_TOPIC_RE = /^modules\/[^/]+\/NDATA\/([^/]+)$/;
const MODULES_NDEATH_TOPIC_RE = /^modules\/[^/]+\/NDEATH\/([^/]+)$/;

const lastSeenWriteByDeviceKey = new Map<string, number>();
const lastIncomingUpsertByHwid = new Map<string, number>();
const poolDescendantsCache = new Map<string, string[]>();

function extractHwidFromTopic(topic: string): { hwid: string; msgType: 'NBIRTH' | 'NDATA' | 'NDEATH' } | null {
  let m = topic.match(MODULES_NBIRTH_TOPIC_RE);
  if (m) return { hwid: m[1], msgType: 'NBIRTH' };
  m = topic.match(MODULES_NDATA_TOPIC_RE);
  if (m) return { hwid: m[1], msgType: 'NDATA' };
  m = topic.match(MODULES_NDEATH_TOPIC_RE);
  if (m) return { hwid: m[1], msgType: 'NDEATH' };
  return null;
}

async function getDescendantsForPool(poolId: string): Promise<string[]> {
  const cached = poolDescendantsCache.get(poolId);
  if (cached) return cached;
  const descendants = await descendantsOfPool(poolId, prisma);
  poolDescendantsCache.set(poolId, descendants);
  return descendants;
}

const logger = {
  warn: (payload: { event: string; err: unknown }) => {
    console.warn(payload);
  },
};

/** Map<poolId, PoolClientState> */
const pools = new Map<string, PoolClientState>();

export interface BrokerConfig {
  url: string; // mqtts://host:port or mqtt://host:port
  servername?: string;
  host?: string;
  port?: number;
  caCert?: string; // PEM
  clientCert?: string; // PEM
  clientKey?: string; // PEM
  username?: string;
  password?: string;
}

/**
 * Ensure an MQTT client exists for the given site.
 * Creates one if not yet present; resets idle timer if it exists.
 */
export async function ensureSiteClient(siteId: string, config: BrokerConfig): Promise<void> {
  const poolId = await getPoolId(siteId, prisma);
  if (!poolId) {
    throw new Error(`Pool not found for site ${siteId}`);
  }
  ensureClientForPool(poolId, config);
}

function ensureClientForPool(poolId: string, config: BrokerConfig): void {
  const existing = pools.get(poolId);

  if (existing) {
    // Reset idle timer — a new subscriber just connected
    if (existing.idleTimer) {
      clearTimeout(existing.idleTimer);
      existing.idleTimer = null;
    }
    return;
  }

  createClient(poolId, config);
}

function createClient(poolId: string, config: BrokerConfig): void {
  // Validate cert SAN against the SNI hostname we send, not against the TCP host.
  const checkServerIdentity = config.servername
    ? (_host: string, cert: import('node:tls').PeerCertificate) =>
        tlsCheckServerIdentity(config.servername!, cert)
    : undefined;

  const tlsOptions =
    config.clientCert && config.clientKey
      ? {
          ca: config.caCert,
          cert: config.clientCert,
          key: config.clientKey,
          rejectUnauthorized: !!config.caCert,
          servername: config.servername,
          ...(checkServerIdentity
            ? ({ checkServerIdentity } as unknown as Record<string, unknown>)
            : {}),
        }
      : {};

  const client = mqtt.connect(config.url, {
    clean: true,
    reconnectPeriod: 0, // we manage reconnect manually with backoff
    username: config.username,
    password: config.password,
    ...tlsOptions,
  });

  const state: PoolClientState = {
    client,
    idleTimer: null,
    reconnectDelay: MIN_BACKOFF_MS,
    poolDescendants: null,
  };
  pools.set(poolId, state);

  client.on('connect', () => {
    state.reconnectDelay = MIN_BACKOFF_MS;
    client.subscribe('#', { qos: 1 }, (err) => {
      if (err) {
          console.error(`[mqtt:pool=${poolId}] subscribe error:`, err.message);
      }
    });
  });

  client.on('message', async (topic, payload) => {
    const receivedAt = Date.now();
    let parsed: unknown;
    let parseError: string | undefined;

    if (topic.startsWith('modules/')) {
      // Attempt CBOR decode first for modules_cloud-main topics
      try {
        const decoded = cborDecode(payload) as Record<string, unknown>;
        // Re-shape to a JSON-friendly form: convert Uint8Array id to hex string
        if (decoded && typeof decoded === 'object') {
          if (decoded['id'] instanceof Uint8Array) {
            decoded['id'] = Buffer.from(decoded['id']).toString('hex');
          }
        }
        parsed = decoded;
      } catch {
        // Fall through to JSON / raw
        try {
          parsed = JSON.parse(payload.toString());
        } catch {
          parsed = payload.toString('base64');
          parseError = 'cbor_and_json_parse_failed';
        }
      }
    } else {
      try {
        parsed = JSON.parse(payload.toString());
      } catch {
        parsed = payload.toString();
      }
    }

    const extracted = extractHwidFromTopic(topic);
    if (extracted?.msgType === 'NDATA') {
      const clientId = extracted.hwid;
      void prisma.gateway
        .findFirst({
          where: { clientId },
          select: { deviceKey: true },
        })
        .then((gateway) => {
          if (!gateway?.deviceKey) return;
          const now = Date.now();
          const lastWriteTs = lastSeenWriteByDeviceKey.get(gateway.deviceKey);
          if (lastWriteTs !== undefined && now - lastWriteTs <= LAST_SEEN_THROTTLE_MS) return;
          lastSeenWriteByDeviceKey.set(gateway.deviceKey, now);
          void prisma.device
            .update({
              where: { deviceKey: gateway.deviceKey },
              data: { lastSeenAt: new Date() },
            })
            .catch((err: unknown) => logger.warn({ event: 'device-lastseen-update-failed', err }));
        })
        .catch((err: unknown) => logger.warn({ event: 'device-lastseen-update-failed', err }));
    }

    if (extracted) {
      try {
        const descendants = await getDescendantsForPool(poolId);
        const existingDevice = await prisma.device.findFirst({
            where: {
              realUuid: extracted.hwid,
              site: {
                brokers: {
                  some: {
                    id: {
                      in: descendants,
                    },
                  },
                },
              },
            },
            select: { deviceKey: true },
          });
        if (existingDevice) return;

        const throttleKey = `${poolId}:${extracted.hwid}`;
        const lastUpsertTs = lastIncomingUpsertByHwid.get(throttleKey);
        if (lastUpsertTs !== undefined && receivedAt - lastUpsertTs <= INCOMING_UPSERT_THROTTLE_MS) return;

        let snippet: unknown = parsed;
        try {
          const s = JSON.stringify(parsed);
          if (s && s.length > PAYLOAD_SNIPPET_MAX_LENGTH) {
            snippet = { _truncated: true, preview: s.slice(0, PAYLOAD_SNIPPET_MAX_LENGTH) };
          }
        } catch {
          snippet = null;
        }

        const upserted = await prisma.incomingDevice.upsert({
            where: {
              rootBrokerId_hwid: {
                rootBrokerId: poolId,
                hwid: extracted.hwid,
              },
            },
            update: {
              lastSeenAt: new Date(),
              lastTopic: topic,
               lastPayloadSnippet: snippet as any,
            },
            create: {
              rootBrokerId: poolId,
              hwid: extracted.hwid,
              lastTopic: topic,
               lastPayloadSnippet: snippet as any,
              status: 'NEW',
             },
            select: { id: true },
           });
        lastIncomingUpsertByHwid.set(throttleKey, receivedAt);
        sseFanout.emitIncomingDeviceUpserted(poolId, upserted.id);
      } catch (err: unknown) {
        logger.warn({ event: 'incoming-device-upsert-failed', err });
      }
    }

    const message = JSON.stringify({
      poolId,
      topic,
      payload: parsed,
      timestamp: new Date().toISOString(),
      ...(parseError ? { parseError } : {}),
    });

    sseFanout.emit(poolId, message);
    void writeMessage(poolId, topic, parsed);
  });

  client.on('error', (err) => {
    console.error(`[mqtt:pool=${poolId}] error:`, err.message);
  });

  client.on('close', () => {
    // Emit retry hint to SSE clients
    const retryMs = state.reconnectDelay;
    sseFanout.emit(poolId, `retry: ${retryMs}\n`);

    // Exponential backoff reconnect
    if (sseFanout.subscriberCount(poolId) > 0) {
      setTimeout(() => {
        if (pools.has(poolId)) {
          client.reconnect();
        }
      }, state.reconnectDelay);
      state.reconnectDelay = Math.min(state.reconnectDelay * 2, MAX_BACKOFF_MS);
    }
  });
}

/**
 * Called when an SSE client disconnects.
 * Starts a 60s idle timer; if no new subscribers arrive, closes the MQTT client.
 */
export async function onSseClientDisconnected(siteId: string): Promise<void> {
  const poolId = await getPoolId(siteId, prisma);
  if (!poolId) return;

  const state = pools.get(poolId);
  if (!state) return;

  if (sseFanout.subscriberCount(poolId) > 0) return;

  if (state.idleTimer) clearTimeout(state.idleTimer);
  state.idleTimer = setTimeout(() => {
    if (sseFanout.subscriberCount(poolId) === 0) {
      state.client.end(true);
      pools.delete(poolId);
    }
  }, IDLE_TIMEOUT_MS);
}

export function getActiveSiteCount(): number {
  return pools.size;
}
