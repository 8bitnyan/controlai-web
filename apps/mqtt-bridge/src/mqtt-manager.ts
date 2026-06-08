import mqtt, { type MqttClient } from 'mqtt';
import { checkServerIdentity as tlsCheckServerIdentity } from 'node:tls';
import { decode as cborDecode } from 'cbor-x';
import { descendantsOfPool, getPoolId } from '@controlai-web/api';
import { normalizeDecodedInbound } from '@controlai-web/shared-types';
import { prisma } from '@controlai-web/db';
import { sseFanout } from './sse-fanout';
import { writeMessage } from './redis-writer';
import { recordLast } from './last-value-cache';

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
// N-class (gateway-level) traffic is repetitive enumeration metadata — 30s
// throttle is fine. D-class (per-child sensor data) is the actual signal
// users want to see — throttle hard at ~2s so a single VM update isn't
// blocked by a slightly earlier MAIN NDATA on the same hwid.
const INCOMING_UPSERT_THROTTLE_N_MS = 30_000;
const INCOMING_UPSERT_THROTTLE_D_MS = 2_000;
const PAYLOAD_SNIPPET_MAX_LENGTH = 2048;
// N-class topics come from the gateway (MAIN); D-class topics come from each
// child device on the RS-485 bus (e.g. DAEJAK_VM). All forms expose the
// publisher's hwid in the last segment.
const MODULES_TOPIC_RE = /^modules\/[^/]+\/(NBIRTH|NDATA|NDEATH|DBIRTH|DDATA|DDEATH)\/([^/]+)$/;

type IncomingMsgType = 'NBIRTH' | 'NDATA' | 'NDEATH' | 'DBIRTH' | 'DDATA' | 'DDEATH';

const lastSeenWriteByDeviceKey = new Map<string, number>();
const lastIncomingUpsertByHwid = new Map<string, number>();
const poolDescendantsCache = new Map<string, string[]>();

function extractHwidFromTopic(topic: string): { hwid: string; msgType: IncomingMsgType } | null {
  const m = topic.match(MODULES_TOPIC_RE);
  if (!m) return null;
  return { hwid: m[2]!, msgType: m[1]! as IncomingMsgType };
}

async function getDescendantsForPool(poolId: string): Promise<string[]> {
  const cached = poolDescendantsCache.get(poolId);
  if (cached) return cached;
  const descendants = await descendantsOfPool(poolId, prisma);
  poolDescendantsCache.set(poolId, descendants);
  return descendants;
}

/**
 * Convert the CBOR `id` byte buffer (variants below) to an uppercase hex
 * string suitable for `IncomingDevice.hwid`:
 *   • Uint8Array         — cbor-x default for byte strings
 *   • Buffer (Node)      — extends Uint8Array, same path
 *   • { type:'Buffer', data:[…] } — JSON re-shape
 *   • number[]           — naive JSON array
 * Returns null when the input doesn't look like 1–32 bytes.
 */
function idBufferToHex(value: unknown): string | null {
  let bytes: number[] | null = null;
  if (value instanceof Uint8Array) {
    bytes = Array.from(value);
  } else if (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (value as { type?: unknown }).type === 'Buffer' &&
    Array.isArray((value as { data?: unknown[] }).data)
  ) {
    bytes = (value as { data: number[] }).data;
  } else if (Array.isArray(value) && value.every((n) => typeof n === 'number' && n >= 0 && n <= 255)) {
    bytes = value as number[];
  } else if (typeof value === 'string' && /^[0-9a-fA-F]+$/.test(value) && value.length % 2 === 0) {
    return value.toUpperCase();
  }
  if (!bytes || bytes.length === 0 || bytes.length > 32) return null;
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/**
 * Extract embedded child devices from a decoded CBOR (or JSON) payload.
 * The DAEJAK_MAIN firmware emits its RS-485 bus roster under `info.devices[]`
 * on NBIRTH/NDATA; some other firmwares put it at `children[]`/`devices[]`/
 * `modules[]` top-level. Returns one entry per recognizable child.
 *
 * Each child is normalized to its own self-contained snippet so the UI can
 * render the same `type`/payload viewer for it as for the parent.
 */
/**
 * Normalise a roster field that may be either an array of children OR a single
 * child object (the CBOR encoder collapses a one-element list to a bare struct
 * when deviceCNT===1). Returns null when the value is absent/nullish.
 */
function toRoster(v: unknown): unknown[] | null {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return [v];
  return null;
}

export function extractChildren(parsed: unknown, parentHwid: string): Array<{ hwid: string; snippet: Record<string, unknown> }> {
  if (!parsed || typeof parsed !== 'object') return [];
  const decoded = parsed as Record<string, unknown>;

  const info = decoded.info && typeof decoded.info === 'object' ? (decoded.info as Record<string, unknown>) : null;
  const candidate =
    (info ? toRoster(info.devices) : null) ??
    toRoster(decoded.children) ??
    toRoster(decoded.devices) ??
    toRoster(decoded.modules);
  if (!candidate) return [];

  const out: Array<{ hwid: string; snippet: Record<string, unknown> }> = [];
  for (const raw of candidate) {
    if (!raw || typeof raw !== 'object') continue;
    const child = raw as Record<string, unknown>;
    const hwid = idBufferToHex(child.id);
    if (!hwid) continue;
    // Tag the parent hwid so the device-tree can render this child nested
    // under its gateway. The `_parentHwid` field is internal (underscore-
    // prefixed) and consumed by `device-tree.tsx`'s synthesized-row pass.
    out.push({ hwid, snippet: { ...child, id: hwid, _parentHwid: parentHwid } });
  }
  return out;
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

    // ── Live emit: fire immediately after decode, before any DB work ──────────
    // This ensures SSE latency is never gated by IncomingDevice persistence.
    const normalized = normalizeDecodedInbound(
      parsed as Record<string, unknown> | undefined,
      { topic, siteGroupId: poolId, ts: Date.now() },
    );
    // Keep poolId at the top level (client maps poolId → siteGroupId).
    // Fall back to raw shape if topic doesn't match modules/... pattern.
    const message = JSON.stringify(
      normalized
        ? { ...normalized, poolId }
        : {
            poolId,
            topic,
            payload: parsed,
            timestamp: new Date().toISOString(),
            ...(parseError ? { parseError } : {}),
          },
    );

    sseFanout.emit(poolId, message);
    recordLast(poolId, message);
    void writeMessage(poolId, topic, parsed);

    // ── Discovery / persistence: fire-and-forget, never gates live emit ──────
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

    void (async () => {
    if (extracted) {
      try {
        const descendants = await getDescendantsForPool(poolId);
        const isNClass = extracted.msgType === 'NBIRTH' || extracted.msgType === 'NDATA' || extracted.msgType === 'NDEATH';

        // ── Publisher row (topic-hwid; gateway for N-class, child for D-class)
        const publisherExisting = await prisma.device.findFirst({
            where: {
              realUuid: extracted.hwid,
              site: { brokers: { some: { id: { in: descendants } } } },
            },
            select: { deviceKey: true },
          });
        if (!publisherExisting) {
          // Throttle per (hwid, msgClass) so a slightly-earlier NDATA on the
          // same hwid does NOT block the richer DDATA that follows. Without
          // this split, MAIN's NDATA→fanout writes the VM's row (under the
          // shared throttle bucket) and the VM's own DDATA gets dropped for
          // ~30s, leaving the snippet stuck on enumeration metadata.
          const msgClass = isNClass ? 'N' : 'D';
          const throttleKey = `${poolId}:${extracted.hwid}:${msgClass}`;
          const throttleMs = isNClass ? INCOMING_UPSERT_THROTTLE_N_MS : INCOMING_UPSERT_THROTTLE_D_MS;
          const lastUpsertTs = lastIncomingUpsertByHwid.get(throttleKey);
          if (lastUpsertTs === undefined || receivedAt - lastUpsertTs > throttleMs) {
            // D-class wire payloads don't carry `_parentHwid` — that linkage
            // is tagged on the row when the parent MAIN's NDATA fanout runs.
            // Preserve it across updates so the device-tree hierarchy doesn't
            // blink-orphan the child between MAIN's NDATAs.
            let preservedParentHwid: string | null = null;
            if (!isNClass) {
              try {
                const existing = await prisma.incomingDevice.findUnique({
                  where: { rootBrokerId_hwid: { rootBrokerId: poolId, hwid: extracted.hwid } },
                  select: { lastPayloadSnippet: true },
                });
                const prevSnippet = existing?.lastPayloadSnippet as Record<string, unknown> | null | undefined;
                if (prevSnippet && typeof prevSnippet === 'object' && typeof prevSnippet._parentHwid === 'string') {
                  preservedParentHwid = prevSnippet._parentHwid;
                }
              } catch {
                /* preservation is best-effort */
              }
            }

            // Tag the snippet's `_source` so the N-class fanout (next block)
            // can decide whether to overwrite. D wins permanently once seen
            // — gateway-level enumeration is strictly less informative than
            // the child's own DBIRTH/DDATA.
            let snippet: unknown = (() => {
              if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return parsed;
              const base: Record<string, unknown> = {
                ...(parsed as Record<string, unknown>),
                _source: msgClass,
              };
              if (preservedParentHwid) base._parentHwid = preservedParentHwid;
              return base;
            })();
            try {
              const s = JSON.stringify(snippet);
              if (s && s.length > PAYLOAD_SNIPPET_MAX_LENGTH) {
                snippet = {
                  _truncated: true,
                  preview: s.slice(0, PAYLOAD_SNIPPET_MAX_LENGTH),
                  _source: msgClass,
                  ...(preservedParentHwid ? { _parentHwid: preservedParentHwid } : {}),
                };
              }
            } catch {
              snippet = null;
            }

            const upserted = await prisma.incomingDevice.upsert({
              where: { rootBrokerId_hwid: { rootBrokerId: poolId, hwid: extracted.hwid } },
              update: { lastSeenAt: new Date(), lastTopic: topic, lastPayloadSnippet: snippet as any },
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
          }
        }

        // ── Children embedded in the N-class payload (RS-485 bus roster) ──
        // Only NBIRTH/NDATA carry the gateway's child enumeration under
        // `info.devices[]`. This block exists to (a) ensure each child has
        // an IncomingDevice row and (b) tag it with `_parentHwid` so the
        // device-tree nests it under the gateway.
        //
        // CRITICAL: this is the *low-value* code path — the child's own
        // DBIRTH/DDATA carries the actual sensor readings. So when an
        // existing row already has a D-source snippet, we must NOT clobber
        // it with the enumeration metadata. We only refresh `lastSeenAt`
        // (and ensure `_parentHwid`) in that case.
        for (const child of isNClass ? extractChildren(parsed, extracted.hwid) : []) {
          // Skip when a Device row already claims this child's hwid in this
          // pool (registered).
          const childExisting = await prisma.device.findFirst({
            where: {
              realUuid: child.hwid,
              site: { brokers: { some: { id: { in: descendants } } } },
            },
            select: { deviceKey: true },
          });
          if (childExisting) continue;

          const throttleKey = `${poolId}:${child.hwid}:N`;
          const lastUpsertTs = lastIncomingUpsertByHwid.get(throttleKey);
          if (lastUpsertTs !== undefined && receivedAt - lastUpsertTs <= INCOMING_UPSERT_THROTTLE_N_MS) continue;

          // Inspect whatever snippet is on the row already. If it's D-sourced,
          // we never overwrite it — just keep `_parentHwid` current and bump
          // `lastSeenAt`. If it's missing or N-sourced, the fanout snippet
          // wins (because nothing better has arrived yet).
          let existingIsDSource = false;
          let existingId: string | null = null;
          try {
            const existing = await prisma.incomingDevice.findUnique({
              where: { rootBrokerId_hwid: { rootBrokerId: poolId, hwid: child.hwid } },
              select: { id: true, lastPayloadSnippet: true },
            });
            existingId = existing?.id ?? null;
            const prev = existing?.lastPayloadSnippet as Record<string, unknown> | null | undefined;
            if (prev && typeof prev === 'object' && prev._source === 'D') existingIsDSource = true;
          } catch {
            /* read is best-effort */
          }

          if (existingIsDSource) {
            // Cheap path: touch lastSeenAt and re-assert parentHwid in case
            // it ever drifts. Snippet stays as-is (D-class payload).
            try {
              if (existingId) {
                await prisma.incomingDevice.update({
                  where: { id: existingId },
                  data: { lastSeenAt: new Date(), lastTopic: topic },
                });
                lastIncomingUpsertByHwid.set(throttleKey, receivedAt);
                sseFanout.emitIncomingDeviceUpserted(poolId, existingId);
              }
            } catch (err: unknown) {
              logger.warn({ event: 'incoming-device-touch-failed', err });
            }
            continue;
          }

          // Snippet for a child is the child sub-object (has {id, type, …})
          // tagged with `_source:'N'` so future D-class messages know they
          // are allowed to overwrite this.
          let childSnippet: unknown = { ...child.snippet, _source: 'N' };
          try {
            const s = JSON.stringify(childSnippet);
            if (s && s.length > PAYLOAD_SNIPPET_MAX_LENGTH) {
              childSnippet = {
                _truncated: true,
                preview: s.slice(0, PAYLOAD_SNIPPET_MAX_LENGTH),
                type: child.snippet.type,
                _source: 'N',
                _parentHwid: extracted.hwid,
              };
            }
          } catch {
            childSnippet = null;
          }

          const upserted = await prisma.incomingDevice.upsert({
            where: { rootBrokerId_hwid: { rootBrokerId: poolId, hwid: child.hwid } },
            update: { lastSeenAt: new Date(), lastTopic: topic, lastPayloadSnippet: childSnippet as any },
            create: {
              rootBrokerId: poolId,
              hwid: child.hwid,
              lastTopic: topic,
              lastPayloadSnippet: childSnippet as any,
              status: 'NEW',
            },
            select: { id: true },
          });
          lastIncomingUpsertByHwid.set(throttleKey, receivedAt);
          sseFanout.emitIncomingDeviceUpserted(poolId, upserted.id);
        }
      } catch (err: unknown) {
        logger.warn({ event: 'incoming-device-upsert-failed', err });
      }
    }
    })();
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
