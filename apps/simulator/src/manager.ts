import { EventEmitter } from 'events';
import * as fs from 'node:fs';
import mqtt, { type MqttClient } from 'mqtt';
import pino from 'pino';
import { prisma } from '@controlai-web/db';
import { Counter } from 'prom-client';
import { TokenBucket } from '@controlai-web/shared-types';
import { decryptToken } from './crypto.js';
import type { GatewayDTO, InboundEvent, SensorConfig } from './types.js';
import { getDeviceType } from '@controlai-web/shared-types';
import { topicFor, encodeNbirth, encodeNdata, encodeNdeath } from './cbor-codec.js';
import { decode } from 'cbor-x';
import { createGenerator, type RuntimeGenerator } from './generators/index.js';

// siteGroup token preserved for wire-compat — see openspec/changes/restructure-site-hierarchy/design.md Decision 6

const SENSOR_TYPES = new Set(['temperature', 'pressure', 'humidity', 'vibration']);
const PATTERNS = new Set(['tilt', 'vibration', 'crack-encoder', 'noise-meter', 'vibrating-wire', 'random-walk', 'random', 'sine']);
function isSensorType(value: unknown): value is SensorConfig['type'] {
  return typeof value === 'string' && SENSOR_TYPES.has(value);
}
function isPattern(value: unknown): value is NonNullable<SensorConfig['pattern']> {
  return typeof value === 'string' && PATTERNS.has(value);
}

export const logger = pino({ name: 'simulator-manager' });
const reconcileMs = Number(process.env.SIM_RECONCILE_MS ?? '5000');
const rateCap = Number(process.env.SIM_RATE_CAP ?? '1000');
const tlsInsecure = process.env.SIM_TLS_INSECURE === 'true';
const buckets = new Map<string, TokenBucket>();
const siteGroupLoops = new Map<string, ReturnType<typeof setInterval>>();
const simRateCapDelays = new Counter({
  name: 'sim_rate_cap_delays_total',
  help: 'Count of simulator publish delay events caused by rate cap',
  // preserved for wire-compat — see design.md Decision 6
  labelNames: ['siteGroupId'],
});

export interface GatewayStatusEvent {
  gatewayId: string;
  status: string;
  error?: string;
}

export interface GatewayOutboxEvent {
  gatewayId: string;
  topic: string;
  payloadSummary: string;
  ts: number;
  readings?: Array<{ sensorId: string; value: number }>;
}

interface GatewayRuntime {
  client: MqttClient;
  intervals: ReturnType<typeof setInterval>[];
  generators: Map<string, RuntimeGenerator>;
  gatewayId: string;
  siteGroupId: string;
}

export const simulatorEvents = new EventEmitter();
simulatorEvents.setMaxListeners(200);

if (tlsInsecure) {
  logger.warn('SIM_TLS_INSECURE=true (DEV ONLY): TLS hostname/certificate verification is disabled for MQTT connections');
}

/** Map<gatewayId, GatewayRuntime> — only populated while sim is publishing. */
const runtimes = new Map<string, GatewayRuntime>();

/**
 * Map<gatewayId, MqttClient> — passive listener connections. One per Gateway
 * row, established as soon as certs are available and maintained for the
 * lifetime of the process, INDEPENDENT of `desiredState` or any device's
 * `simulationDesired` flag.
 *
 * Listener uses a distinct MQTT clientId (`${gw.clientId}-listen`) so it can
 * coexist with the physical board on the broker without one kicking the other.
 * Same TLS cert/key — the broker authenticates by mTLS, not by clientId.
 *
 * When `startGateway` (active publisher) takes over, the listener is torn
 * down first to free up subscriber bookkeeping; `stopGateway` restarts it.
 */
const listeners = new Map<string, MqttClient>();
/** Map<gatewayId, consecutiveErrorCount> — used by the watchdog to detect
 *  listeners stuck retrying with stale creds and force-reload them. */
const listenerErrorCounts = new Map<string, number>();

function getBucket(siteGroupId: string): TokenBucket {
  // preserved for wire-compat — see design.md Decision 6
  const existing = buckets.get(siteGroupId);
  if (existing) return existing;
  const next = new TokenBucket({ capacity: rateCap, refillPerSec: rateCap });
  buckets.set(siteGroupId, next);
  return next;
}

export function resolveSensorRuntime(sensor: SensorConfig): SensorConfig {
  const manifest = (sensor.deviceTypeId ? getDeviceType(sensor.deviceTypeId) : null) ?? getDeviceType('core-generic-sensor');
  if (!manifest) {
    throw new Error('Missing required core-generic-sensor device manifest');
  }

  const intervalMs = Math.max(sensor.intervalMs ?? manifest.defaultSignal?.rateMs ?? 1000, manifest.constraints.minIntervalMs ?? 100);

  return {
    ...sensor,
    intervalMs,
    deviceTypeId: manifest.id,
  };
}

function emitStatus(gatewayId: string, status: string, error?: string): void {
  const evt: GatewayStatusEvent = { gatewayId, status, error };
  simulatorEvents.emit('gatewayStatus', evt);
  simulatorEvents.emit(`gatewayStatus:${gatewayId}`, evt);
}

function emitOutbox(evt: GatewayOutboxEvent): void {
  simulatorEvents.emit('gatewayOutbox', evt);
  simulatorEvents.emit(`gatewayOutbox:${evt.gatewayId}`, evt);
}

// Dev-only inspection: append every board payload to a JSONL file so operators
// can see exactly what the real firmware sends (children with type=DAEJAK_VM,
// piggybacked sensor groups, NBIRTH/NDEATH framing, etc.). Also keep a per-key
// "first payload" snapshot for quick diffing. Disabled when SIM_DUMP_BOARD_PAYLOAD!=='true'.
const dumpedBoardKeys = new Set<string>();
const DUMP_JSONL_PATH = '/tmp/board-payload-stream.jsonl';
function maybeDumpBoardPayload(key: string, decoded: unknown, raw: Buffer): void {
  if (process.env.SIM_DUMP_BOARD_PAYLOAD !== 'true') return;
  try {
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      key,
      rawHex: raw.toString('hex'),
      decoded,
    }, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    fs.appendFileSync(DUMP_JSONL_PATH, line + '\n');
    if (!dumpedBoardKeys.has(key)) {
      dumpedBoardKeys.add(key);
      const snapshotPath = `/tmp/board-payload-${key.replace(/[/]/g, '_')}.json`;
      fs.writeFileSync(snapshotPath, JSON.stringify({ key, capturedAt: new Date().toISOString(), rawHex: raw.toString('hex'), decoded }, null, 2));
      logger.info({ snapshotPath, key }, 'First payload snapshot written');
    }
  } catch (err) {
    logger.warn({ err }, 'Failed to dump board payload');
  }
}

/**
 * Convert a CBOR-decoded id field (Buffer / Uint8Array / number[]) into the
 * 24-char uppercase hex string used as `Device.realUuid` in the registration
 * spec (matches `parseStatusOutput.bus485.children[].raw`).
 *
 * Returns `null` if the input is not a recognized binary id container — caller
 * keeps the raw payload field unchanged in that case.
 */
function idBufferToHex(id: unknown): string | null {
  let bytes: number[] | null = null;
  if (id instanceof Uint8Array) bytes = Array.from(id);
  else if (Array.isArray(id) && id.every((n) => typeof n === 'number' && n >= 0 && n <= 255)) bytes = id as number[];
  else if (id && typeof id === 'object' && (id as { type?: string }).type === 'Buffer' && Array.isArray((id as { data?: unknown[] }).data)) {
    bytes = (id as { data: number[] }).data;
  }
  if (!bytes || bytes.length !== 12) return null;
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/**
 * DAEJAK D-channel readings live under `decoded.info` as named keys
 * (angX/angY/angZ/accX/accY/accZ/temp/kine/…). Convert each numeric channel
 * into a flat reading row tagged with the child's hardware id so the UI can
 * match it against `Device.realUuid`.
 *
 * Field-name agnostic: every finite-number entry under info becomes a
 * `<hwid>:<channel>` reading. Works for any future firmware that exposes
 * channels under `info`.
 */
function extractInfoChannelReadings(decoded: Record<string, unknown>, ts: number): Array<{ sensorId: string; value: number; ts: number }> {
  const info = decoded.info as Record<string, unknown> | undefined;
  if (!info || typeof info !== 'object') return [];
  const hwid = idBufferToHex(decoded.id);
  if (!hwid) return [];
  const out: Array<{ sensorId: string; value: number; ts: number }> = [];
  for (const [key, raw] of Object.entries(info)) {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    out.push({ sensorId: `${hwid}:${key}`, value: raw, ts });
  }
  return out;
}

export function parseInboundEvent(params: { topic: string; payload: Buffer; siteGroupId: string; gatewayClientId: string }): InboundEvent | null {
  // preserved for wire-compat — see design.md Decision 6
  const parts = params.topic.split('/');
  if (parts.length < 4 || parts[0] !== 'modules') return null;
  const msgType = parts[2] ?? '';
  const clientId = parts[3] ?? '';
  if (!msgType || !clientId) return null;
  const ts = Date.now();
  let readings: Array<{ sensorId: string; value: number; ts: number }> | undefined;
  let payloadSummary = msgType;
  let decoded: Record<string, unknown> | undefined;
  let children: Array<Record<string, unknown>> | undefined;
  // 'sim' = our simulator's own publishes (type:'MAIN'); 'board' = real firmware
  // (type:'DAEJAK_*' or anything else). Source can't be derived from clientId
  // alone — post-handshake the physical board reuses the gateway's clientId
  // when published via the bridge, and pre-handshake it uses its own hw id.
  let source: 'sim' | 'board' = 'board';
  try {
    decoded = decode(params.payload) as Record<string, unknown>;
    maybeDumpBoardPayload(`${params.siteGroupId}-${msgType}-${clientId}`, decoded, params.payload);

    // Source detection by payload `type` discriminator. Our cbor-codec.ts
    // encodes simulator NDATA with type='MAIN'; real DAEJAK firmware uses
    // type='DAEJAK_MAIN' / 'DAEJAK_VM' / 'DAEJAK_*'. This is robust against
    // the clientId collision after registration.
    const payloadType = typeof decoded?.type === 'string' ? (decoded.type as string) : '';
    source = payloadType === 'MAIN' ? 'sim' : 'board';

    // ── Children enumeration ────────────────────────────────────────────────
    // NBIRTH/NDATA from DAEJAK_MAIN embed the RS-485 child roster under
    // `info.devices[]`. Normalize each child so the UI can join on hex hwid.
    const infoDevices =
      decoded?.info && typeof decoded.info === 'object' && Array.isArray((decoded.info as Record<string, unknown>).devices)
        ? ((decoded.info as Record<string, unknown>).devices as unknown[])
        : null;
    const topLevelChildren =
      (Array.isArray(decoded?.children) && decoded.children) ||
      (Array.isArray(decoded?.devices) && decoded.devices) ||
      (Array.isArray(decoded?.modules) && decoded.modules) ||
      null;
    const rawChildren = infoDevices ?? topLevelChildren;
    if (rawChildren) {
      children = rawChildren.map((c): Record<string, unknown> => {
        const obj: Record<string, unknown> =
          c && typeof c === 'object' ? (c as Record<string, unknown>) : { value: c };
        const hwid = idBufferToHex((obj as { id?: unknown }).id);
        return hwid ? { ...obj, idHex: hwid } : obj;
      });
    }

    // ── Readings extraction ────────────────────────────────────────────────
    // Three shapes supported, in priority order:
    //   1. decoded.readings[] (our sim's wrapper format)
    //   2. decoded.info.{namedChannel} on D-channel msgs (real DAEJAK_VM:
    //      DBIRTH/DDATA → flatten each numeric info entry to a reading keyed
    //      `<hwid>:<channel>`)
    const rawReadings = Array.isArray(decoded?.readings) ? decoded.readings : [];
    if (rawReadings.length > 0) {
      readings = rawReadings.map((item) => {
        const row = item as Record<string, unknown>;
        const sensorId = typeof row.sensorId === 'string' ? row.sensorId : null;
        const value = typeof row.value === 'number' ? row.value : null;
        const readingTs = typeof row.ts === 'number' ? row.ts : ts;
        return sensorId && value !== null ? { sensorId, value, ts: readingTs } : null;
      }).filter((v): v is { sensorId: string; value: number; ts: number } => v !== null);
    } else if ((msgType === 'DDATA' || msgType === 'DBIRTH') && decoded) {
      readings = extractInfoChannelReadings(decoded, ts);
    }

    // ── Summary line ───────────────────────────────────────────────────────
    if (msgType === 'NDATA') {
      const head = (readings ?? []).slice(0, 4).map((r) => `${r.sensorId}=${r.value.toFixed(3)}`).join(', ');
      const childTag = children?.length ? ` +${children.length} children` : '';
      payloadSummary = `NDATA ${readings?.length ?? 0} readings${head ? `: ${head}` : ''}${childTag}`.slice(0, 240);
    } else if (msgType === 'NBIRTH') {
      payloadSummary = `NBIRTH ${rawReadings.length} sensors${children?.length ? ` +${children.length} children` : ''}`;
    } else if (msgType === 'NDEATH') {
      payloadSummary = 'NDEATH';
    } else if (msgType === 'DBIRTH' || msgType === 'DDATA') {
      const hwid = idBufferToHex(decoded?.id);
      const head = (readings ?? []).slice(0, 4).map((r) => `${r.sensorId.split(':')[1]}=${r.value.toFixed(3)}`).join(', ');
      payloadSummary = `${msgType} ${hwid ?? '?'} ${readings?.length ?? 0}ch${head ? `: ${head}` : ''}`.slice(0, 240);
    }
  } catch {
    payloadSummary = `${msgType} (decode failed)`;
  }
  return {
    siteGroupId: params.siteGroupId,
    topic: params.topic,
    msgType,
    clientId,
    ts,
    payloadSummary,
    readings,
    children,
    decoded,
    source,
  };
}

async function loadGateway(gatewayId: string): Promise<GatewayDTO & {
  rootCaPemEnc: string;
  clientCertPemEnc: string;
  clientKeyPemEnc: string;
}> {
  const row = await prisma.gateway.findUniqueOrThrow({ where: { id: gatewayId } });
  return {
    id: row.id,
    canvasNodeId: row.canvasNodeId,
    siteGroupId: row.siteId,
    label: row.label,
    kind: row.kind as GatewayDTO['kind'],
    mode: row.mode as GatewayDTO['mode'],
    endpointURL: row.endpointURL,
    tlsServername: row.tlsServername,
    brokerHost: row.brokerHost,
    brokerPort: row.brokerPort,
    groupId: row.groupId,
    clientId: row.clientId,
    hasCerts: Boolean(row.rootCaPemEnc && row.clientCertPemEnc && row.clientKeyPemEnc),
    sensors: row.sensors as unknown as SensorConfig[],
    jsonTopicTemplate: row.jsonTopicTemplate,
    desiredState: row.desiredState as GatewayDTO['desiredState'],
    lastStatus: row.lastStatus as GatewayDTO['lastStatus'],
    lastError: row.lastError,
    rootCaPemEnc: row.rootCaPemEnc,
    clientCertPemEnc: row.clientCertPemEnc,
    clientKeyPemEnc: row.clientKeyPemEnc,
  };
}

async function updateStatus(gatewayId: string, status: string, error?: string | null): Promise<void> {
  await prisma.gateway.update({
    where: { id: gatewayId },
    data: { lastStatus: status, lastError: error ?? null },
  });
}

/**
 * Open (or reuse) a passive listener-only MQTT connection for the given
 * Gateway. Subscribes to its inbound topic and emits `siteGroupInbound`
 * events for every message — same pipeline the active publisher uses, so the
 * UI sees real-board traffic regardless of simulation state.
 *
 * No-op when the publisher (`runtimes`) is already active for this gateway —
 * the publisher's own connection already subscribes; running both would
 * double-deliver every message to React.
 *
 * Failures are logged and swallowed (missing certs, bad endpoint, etc.) so a
 * single broken Gateway row never crashes the simulator process.
 */
export async function ensureGatewayListener(gatewayId: string): Promise<void> {
  if (runtimes.has(gatewayId)) return; // publisher already subscribing
  const existing = listeners.get(gatewayId);
  if (existing && (existing.connected || existing.reconnecting)) return;

  let gw: Awaited<ReturnType<typeof loadGateway>>;
  try {
    gw = await loadGateway(gatewayId);
  } catch (err) {
    logger.warn({ gatewayId, err }, 'Listener: failed to load gateway');
    return;
  }
  if (!gw.hasCerts) {
    logger.debug({ gatewayId }, 'Listener: gateway has no certs — skipping');
    return;
  }
  if (gw.mode !== 'cbor-modules-cloud') {
    logger.debug({ gatewayId, mode: gw.mode }, 'Listener: non-cbor mode unsupported — skipping');
    return;
  }

  let rootCaPem: string;
  let clientCertPem: string;
  let clientKeyPem: string;
  try {
    rootCaPem = decryptToken(gw.rootCaPemEnc);
    clientCertPem = decryptToken(gw.clientCertPemEnc);
    clientKeyPem = decryptToken(gw.clientKeyPemEnc);
  } catch (err) {
    logger.warn({ gatewayId, err }, 'Listener: cert decryption failed');
    return;
  }

  const endpoint = new URL(gw.endpointURL);
  const tcpHost = gw.brokerHost ?? endpoint.hostname;
  const tcpPort = gw.brokerPort ?? (endpoint.port ? Number(endpoint.port) : 8883);
  const servername = gw.tlsServername ?? endpoint.hostname;
  const connectUrl = `mqtts://${tcpHost}:${tcpPort}`;
  const { checkServerIdentity: defaultCheck } = await import('node:tls');
  const checkServerIdentity = (_host: string, cert: import('node:tls').PeerCertificate) =>
    defaultCheck(servername, cert);

  // Distinct clientId: broker can host both the listener and the real board
  // (or the active sim publisher) under the same cert with no MQTT-session
  // collision.
  const listenerClientId = `${gw.clientId}-listen`;
  const inboundTopic =
    process.env.SIM_DUMP_BOARD_PAYLOAD === 'true' ? `modules/#` : `modules/${gw.groupId}/+/+`;

  const client = mqtt.connect(connectUrl, {
    clientId: listenerClientId,
    clean: true,
    reconnectPeriod: 5000,
    ca: rootCaPem,
    cert: clientCertPem,
    key: clientKeyPem,
    rejectUnauthorized: !tlsInsecure,
    servername,
    ...({ checkServerIdentity } as unknown as Record<string, unknown>),
  });
  listeners.set(gatewayId, client);

  client.on('connect', () => {
    listenerErrorCounts.delete(gatewayId);
    logger.info({ gatewayId, listenerClientId, inboundTopic }, 'Listener connected');
    client.subscribe(inboundTopic, { qos: 0 }, (err) => {
      if (err) logger.warn({ gatewayId, err: err.message }, 'Listener subscribe failed');
      else logger.info({ gatewayId, inboundTopic }, 'Listener subscribed');
    });
  });

  client.on('message', (topic, payload) => {
    const evt = parseInboundEvent({
      topic,
      payload,
      siteGroupId: gw.siteGroupId,
      gatewayClientId: gw.clientId,
    });
    if (!evt) return;
    simulatorEvents.emit('siteGroupInbound', evt);
    // preserved for wire-compat — see design.md Decision 6
    simulatorEvents.emit(`siteGroupInbound:${gw.siteGroupId}`, evt);
  });

  client.on('error', (err) => {
    logger.error({ gatewayId, err: err.message }, 'Listener error');
    listenerErrorCounts.set(gatewayId, (listenerErrorCounts.get(gatewayId) ?? 0) + 1);
  });

  client.on('close', () => {
    logger.info({ gatewayId }, 'Listener disconnected');
  });
}

/** Close the listener (used when the active publisher takes over). */
export function stopGatewayListener(gatewayId: string): void {
  const client = listeners.get(gatewayId);
  if (!client) return;
  try {
    client.end(true);
  } catch (err) {
    logger.warn({ gatewayId, err }, 'Listener end error');
  }
  listeners.delete(gatewayId);
}

/**
 * Force-recreate a listener with freshly-loaded creds (use after Gateway row
 * cert rotation, endpoint change, etc.). Internally just stop + ensure.
 */
export async function reloadGatewayListener(gatewayId: string): Promise<void> {
  stopGatewayListener(gatewayId);
  await ensureGatewayListener(gatewayId);
}

/**
 * Open listeners for every Gateway row in the database. Safe to call on boot
 * and whenever the Gateway roster changes (e.g. after `gateway.create` /
 * `gateway.delete`). Idempotent per-gateway.
 */
export async function ensureAllGatewayListeners(): Promise<void> {
  const ids = await prisma.gateway
    .findMany({ select: { id: true } })
    .then((rows) => rows.map((r) => r.id));
  for (const id of ids) {
    try {
      await ensureGatewayListener(id);
    } catch (err) {
      logger.warn({ gatewayId: id, err }, 'ensureAllGatewayListeners: per-gateway error');
    }
  }
}

/**
 * Self-healing watchdog: every `intervalMs` poll the DB for new Gateway rows
 * (e.g. just-materialized by canvas-apply) and ensure a listener exists. Also
 * tears down listeners whose Gateway rows were deleted.
 *
 * Cheap (a single `select id from "Gateway"` per tick); idempotent because
 * `ensureGatewayListener` skips already-connected clients.
 */
let watchdogTimer: ReturnType<typeof setInterval> | null = null;
export function startGatewayListenerWatchdog(intervalMs = 10_000): void {
  if (watchdogTimer) return;
  watchdogTimer = setInterval(() => {
    void (async () => {
      try {
        const rows = await prisma.gateway.findMany({ select: { id: true } });
        const liveIds = new Set(rows.map((r) => r.id));
        // Attach to anything new.
        for (const id of liveIds) {
          if (!listeners.has(id) && !runtimes.has(id)) {
            await ensureGatewayListener(id);
          }
        }
        // Detach from anything deleted.
        for (const id of Array.from(listeners.keys())) {
          if (!liveIds.has(id)) {
            logger.info({ gatewayId: id }, 'Watchdog: gateway row deleted — closing listener');
            stopGatewayListener(id);
          }
        }
        // Force-reload listeners that have been failing repeatedly — this
        // recovers from rotated certs / changed endpoint without a restart.
        for (const [id, count] of listenerErrorCounts.entries()) {
          if (count >= 5 && listeners.has(id)) {
            logger.warn({ gatewayId: id, count }, 'Watchdog: listener stuck — reloading with fresh creds');
            listenerErrorCounts.delete(id);
            await reloadGatewayListener(id);
          }
        }
      } catch (err) {
        logger.warn({ err }, 'Watchdog tick error (continuing)');
      }
    })();
  }, intervalMs);
  logger.info({ intervalMs }, 'Gateway listener watchdog started');
}

export async function startGateway(gatewayId: string, sensorsOverride?: SensorConfig[]): Promise<void> {
  if (runtimes.has(gatewayId)) {
    logger.info({ gatewayId }, 'Gateway already running');
    return;
  }

  // Active publisher takes the gateway's own MQTT clientId — release the
  // passive listener first so the broker sees a single session under the
  // listener's distinct clientId path and a single session under the gateway's
  // own clientId path here.
  stopGatewayListener(gatewayId);

  const gw = await loadGateway(gatewayId);
  const rootCaPem = decryptToken(gw.rootCaPemEnc);
  const clientCertPem = decryptToken(gw.clientCertPemEnc);
  const clientKeyPem = decryptToken(gw.clientKeyPemEnc);

  const sensors = (sensorsOverride ?? (gw.sensors as SensorConfig[])).map((sensor) => resolveSensorRuntime(sensor));

  // Build LWT for cbor mode
  const ndeath = gw.mode === 'cbor-modules-cloud' ? encodeNdeath(gw) : null;
  const deathTopic = gw.mode === 'cbor-modules-cloud' ? topicFor(gw, 'NDEATH') : null;

  // Persist desiredState='running' so boot-reconcile resumes this gateway on
  // every simulator restart (tsx watch hot-reload, dev server restart, etc.).
  // Without this, the runtime is lost the moment the parent process exits.
  await prisma.gateway.update({
    where: { id: gatewayId },
    data: { desiredState: 'running' },
  });
  emitStatus(gatewayId, 'connecting');
  await updateStatus(gatewayId, 'connecting');

  const endpoint = new URL(gw.endpointURL);
  const tcpHost = gw.brokerHost ?? endpoint.hostname;
  const tcpPort = gw.brokerPort ?? (endpoint.port ? Number(endpoint.port) : 8883);
  const servername = gw.tlsServername ?? endpoint.hostname;
  const connectUrl = `mqtts://${tcpHost}:${tcpPort}`;

  // Custom cert-identity check: validate cert SAN against the SNI hostname we sent,
  // not against the TCP connect host (which is an IP or routing FQDN that won't be in the SAN).
  const { checkServerIdentity: defaultCheck } = await import('node:tls');
  const checkServerIdentity = (_host: string, cert: import('node:tls').PeerCertificate) =>
    defaultCheck(servername, cert);

  const client = mqtt.connect(connectUrl, {
    clientId: gw.clientId,
    clean: true,
    reconnectPeriod: 5000,
    ca: rootCaPem,
    cert: clientCertPem,
    key: clientKeyPem,
    rejectUnauthorized: !tlsInsecure,
    servername,
    // mqtt.js IClientOptions doesn't declare checkServerIdentity, but it forwards
    // unknown TLS options to tls.connect. Cast through unknown to bypass the lint.
    ...({ checkServerIdentity } as unknown as Record<string, unknown>),
    ...(ndeath && deathTopic
      ? {
          will: {
            topic: deathTopic,
            payload: ndeath,
            qos: 1,
            retain: false,
          },
        }
      : {}),
  });

  const generators = new Map<string, RuntimeGenerator>();
  for (const sensor of sensors) {
    generators.set(sensor.id, createGenerator(sensor));
  }

  const intervals: ReturnType<typeof setInterval>[] = [];
  const runtime: GatewayRuntime = { client, intervals, generators, gatewayId, siteGroupId: gw.siteGroupId };
  runtimes.set(gatewayId, runtime);

  client.on('connect', () => {
    logger.info({ gatewayId }, 'Gateway connected');
    emitStatus(gatewayId, 'connected');
    void updateStatus(gatewayId, 'connected');

    // Publish NBIRTH for cbor mode
    if (gw.mode === 'cbor-modules-cloud') {
      const nbirth = encodeNbirth(gw, sensors);
      const topic = topicFor(gw, 'NBIRTH');
      client.publish(topic, nbirth, { qos: 1 }, (err) => {
        if (err) logger.error({ gatewayId, err }, 'NBIRTH publish error');
      });
      emitOutbox({
        gatewayId,
        topic,
        payloadSummary: `NBIRTH ${sensors.length} sensors [${sensors.map((s) => s.id).join(',')}]`,
        ts: Date.now(),
      });

      // In diagnostic dump mode, widen to capture every topic under `modules/`
      // so we see what topic the physical board actually publishes to.
      const inboundTopic =
        process.env.SIM_DUMP_BOARD_PAYLOAD === 'true'
          ? `modules/#`
          : `modules/${gw.groupId}/+/+`;
      client.subscribe(inboundTopic, { qos: 0 }, (err) => {
        if (err) logger.warn({ gatewayId, err: err.message }, 'broker inbound subscribe failed');
        else logger.info({ gatewayId, inboundTopic }, 'broker inbound subscribed');
      });
    }

    // Start per-sensor publish intervals
    for (const sensor of sensors) {
      const gen = generators.get(sensor.id)!;
      const interval = setInterval(() => {
        void (async () => {
        if (!client.connected) return;
        const value = gen.next();
        const ts = Date.now();
        const startTs = Date.now();
        await getBucket(gw.siteGroupId).acquire();
        if (Date.now() - startTs > 0) {
          simRateCapDelays.inc({ siteGroupId: gw.siteGroupId });
        }

        if (gw.mode === 'cbor-modules-cloud') {
          const values = Array.isArray(value) ? value : [value];
          const readings = values.map((v, idx) => ({ sensorId: values.length > 1 ? `${sensor.id}-${idx + 1}` : sensor.id, value: v, ts }));
          const payload = encodeNdata(gw, readings);
          const topic = topicFor(gw, 'NDATA');
          client.publish(topic, payload, { qos: 0 });
          emitOutbox({
            gatewayId,
            topic,
             payloadSummary: `NDATA ${sensor.id}=${values.map((v) => v.toFixed(3)).join(',')}`,
             ts,
             readings: readings.map((r) => ({ sensorId: r.sensorId, value: r.value })),
           });
         } else {
          // json mode
          const template = gw.jsonTopicTemplate ?? `gateways/${gw.clientId}/sensors/${sensor.id}`;
          const topic = template
            .replace('{siteId}', gw.groupId)
            .replace('{sensorId}', sensor.id);
          const body = JSON.stringify({ sensorId: sensor.id, value, ts, unit: sensor.unit });
          client.publish(topic, body, { qos: 0 });
          emitOutbox({
            gatewayId,
            topic,
             payloadSummary: JSON.stringify({ sensorId: sensor.id, value }).slice(0, 80),
             ts,
             readings: Array.isArray(value)
               ? value.map((v, idx) => ({ sensorId: `${sensor.id}-${idx + 1}`, value: v }))
               : [{ sensorId: sensor.id, value }],
           });
         }
        })();
      }, sensor.intervalMs);
      intervals.push(interval);
    }
  });

  client.on('message', (topic, payload) => {
    const evt = parseInboundEvent({
      topic,
      payload,
      siteGroupId: gw.siteGroupId,
      gatewayClientId: gw.clientId,
    });
    if (!evt) return;
    simulatorEvents.emit('siteGroupInbound', evt);
    // preserved for wire-compat — see design.md Decision 6
    simulatorEvents.emit(`siteGroupInbound:${gw.siteGroupId}`, evt);
  });

  client.on('error', (err) => {
    logger.error({ gatewayId, err: err.message }, 'Gateway error');
    emitStatus(gatewayId, 'error', err.message);
    void updateStatus(gatewayId, 'error', err.message);
  });

  client.on('close', () => {
    logger.info({ gatewayId }, 'Gateway disconnected');
    emitStatus(gatewayId, 'disconnected');
    void updateStatus(gatewayId, 'disconnected');
  });
}

export async function stopGateway(gatewayId: string): Promise<void> {
  const runtime = runtimes.get(gatewayId);
  if (!runtime) return;

  // Clear sensor intervals
  for (const interval of runtime.intervals) {
    clearInterval(interval);
  }

  try {
    const gw = await loadGateway(gatewayId);
    if (gw.mode === 'cbor-modules-cloud' && runtime.client.connected) {
      const ndeath = encodeNdeath(gw);
      const topic = topicFor(gw, 'NDEATH');
      await new Promise<void>((resolve) => {
        runtime.client.publish(topic, ndeath, { qos: 1, retain: false }, () => resolve());
        emitOutbox({
          gatewayId,
          topic,
          payloadSummary: 'NDEATH',
          ts: Date.now(),
        });
      });
    }
  } catch (err) {
    logger.warn({ gatewayId, err }, 'Error publishing NDEATH on stop');
  }

  runtime.client.end(true);
  runtimes.delete(gatewayId);

  await prisma.gateway.update({
    where: { id: gatewayId },
    data: { desiredState: 'stopped', lastStatus: 'stopped', lastError: null },
  });

  emitStatus(gatewayId, 'stopped');
  logger.info({ gatewayId }, 'Gateway stopped');

  // Re-attach the passive listener now that the publisher has released its
  // MQTT session — guarantees real-board NBIRTH/NDATA/DBIRTH/DDATA keep
  // flowing into the UI even while simulation is off.
  try {
    await ensureGatewayListener(gatewayId);
  } catch (err) {
    logger.warn({ gatewayId, err }, 'Failed to restart listener after stop');
  }
}

export function gatewayStatus(gatewayId: string): { status: string; connected: boolean } {
  const runtime = runtimes.get(gatewayId);
  if (!runtime) {
    return { status: 'stopped', connected: false };
  }
  return {
    status: runtime.client.connected ? 'connected' : 'connecting',
    connected: runtime.client.connected,
  };
}

export function activeGatewayIds(): string[] {
  return Array.from(runtimes.keys());
}

export async function reconcileSiteGroup(siteGroupId: string): Promise<void> {
  // preserved for wire-compat — see design.md Decision 6
  const devices = await prisma.device.findMany({
    where: { siteId: siteGroupId, simulationDesired: true },
    include: { children: true },
    orderBy: { parentDeviceKey: 'asc' },
  });

  const byParent = new Map<string | null, typeof devices>();
  for (const device of devices) {
    const key = device.parentDeviceKey;
    const group = byParent.get(key) ?? [];
    group.push(device);
    byParent.set(key, group);
  }

  const parentDevices = byParent.get(null) ?? [];
  const desiredGatewayIds = new Set<string>();
  for (const gatewayDevice of parentDevices) {
    const manifest = getDeviceType(gatewayDevice.deviceTypeId);
    if (!manifest || manifest.category !== 'gateway') continue;
    const gateway = await prisma.gateway.findUnique({ where: { deviceKey: gatewayDevice.deviceKey } });
    if (!gateway) continue;
    desiredGatewayIds.add(gateway.id);
    const children = byParent.get(gatewayDevice.deviceKey) ?? [];
    if (children.length === 0) {
      logger.warn({ event: 'sim-falling-back-to-jsonb', gatewayId: gateway.id });
      await startGateway(gateway.id);
      continue;
    }
    const sensors: SensorConfig[] = children.map((child) => {
      const signal = ((child.config as Record<string, unknown> | null)?.signal ?? {}) as Record<string, unknown>;
      const manifest = getDeviceType(child.deviceTypeId);
      const defaults = manifest?.defaultSignal;
      const sensorType: SensorConfig['type'] = isSensorType(signal.type) ? signal.type : 'temperature';
      return {
        id: child.canvasNodeId,
        label: child.canvasNodeId,
        unit: typeof signal.unit === 'string' ? signal.unit : defaults?.units ?? 'raw',
        type: sensorType,
        pattern: isPattern(signal.pattern) ? signal.pattern : 'random-walk',
        min: typeof signal.min === 'number' ? signal.min : 0,
        max: typeof signal.max === 'number' ? signal.max : 100,
        walkStep: typeof signal.walkStep === 'number' ? signal.walkStep : 1,
        intervalMs: typeof signal.intervalMs === 'number' ? signal.intervalMs : defaults?.rateMs ?? 1000,
        deviceTypeId: child.deviceTypeId,
      };
    });
    await startGateway(gateway.id, sensors);
  }

  for (const runtime of runtimes.values()) {
    if (runtime.siteGroupId === siteGroupId && !desiredGatewayIds.has(runtime.gatewayId)) {
      await stopGateway(runtime.gatewayId);
    }
  }

  if (!siteGroupLoops.has(siteGroupId)) {
    const loop = setInterval(() => {
      void reconcileSiteGroup(siteGroupId);
    }, reconcileMs);
    siteGroupLoops.set(siteGroupId, loop);
  }
}
