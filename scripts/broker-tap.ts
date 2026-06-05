#!/usr/bin/env tsx
/**
 * Live broker tap — the decisive OFF-vs-ON test for the "graph freezes when I
 * turn the process on" bug.
 *
 * Connects to the live EMQX broker with the System Root cert (same identity the
 * mqtt-bridge uses), subscribes to everything, decodes each message the way the
 * bridge does, and prints a rolling breakdown every 2s of:
 *
 *     source(sim|board) × msgType × publisher-clientId  →  count, sample sensorIds
 *
 * HOW TO USE
 *   1. bun scripts/broker-tap.ts        (leave it running in a terminal)
 *   2. With your process OFF, watch one breakdown cycle — note which
 *      source/msgType rows are flowing (esp. any `source=sim`).
 *   3. Turn your process ON. Watch the breakdown change.
 *
 * INTERPRETATION
 *   - If `source=sim NDATA` STOPS when you turn the process on, that's why the
 *     sim canvas node (realUuid=null, only maps source=sim) freezes.
 *   - If `source=board DDATA` from a real hwid appears/replaces it, the wire is
 *     fine but the web can't map board readings to that unregistered node.
 *
 * Read-only: subscribes, never publishes. Ctrl+C to stop.
 */
import mqtt from '../apps/mqtt-bridge/node_modules/mqtt';
import { decode as cborDecode } from '../apps/mqtt-bridge/node_modules/cbor-x';
import { PrismaClient } from '../packages/db/node_modules/@prisma/client';
import { resolveBrokerChain } from '../packages/api/src/lib/resolve-broker-chain';
import { decryptToken } from '../packages/api/src/lib/crypto';
import { checkServerIdentity as defaultCheck } from 'node:tls';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const BROKER_ID = arg('broker') ?? 'cmpthcaxd000eqo8s48ljs33n'; // System Root

type Row = { count: number; lastSensors: string[]; lastTs: number };
const table = new Map<string, Row>();

function bump(source: string, msgType: string, clientId: string, sensors: string[]) {
  const key = `${source.padEnd(5)} | ${msgType.padEnd(7)} | ${clientId}`;
  const row = table.get(key) ?? { count: 0, lastSensors: [], lastTs: 0 };
  row.count += 1;
  if (sensors.length) row.lastSensors = sensors.slice(0, 3);
  row.lastTs = Date.now();
  table.set(key, row);
}

async function main() {
  const prisma = new PrismaClient();
  const resolved = await resolveBrokerChain(BROKER_ID, prisma);
  await prisma.$disconnect();
  if (!resolved?.endpoint || !resolved.mqttCert || !resolved.mqttKey || !resolved.mqttCa || !resolved.tlsServername) {
    throw new Error('resolved broker missing endpoint/cert/key/ca/servername');
  }
  const servername = resolved.tlsServername;
  const checkServerIdentity = (_h: string, c: import('node:tls').PeerCertificate) => defaultCheck(servername, c);
  const client = mqtt.connect(resolved.endpoint, {
    clientId: `broker-tap-${Math.random().toString(36).slice(2, 8)}`,
    clean: true,
    reconnectPeriod: 2000,
    ca: decryptToken(resolved.mqttCa),
    cert: decryptToken(resolved.mqttCert),
    key: decryptToken(resolved.mqttKey),
    rejectUnauthorized: true,
    servername,
    ...({ checkServerIdentity } as unknown as Record<string, unknown>),
  });

  client.on('connect', () => {
    console.log(`[tap] connected to ${resolved.endpoint} (servername=${servername})`);
    client.subscribe('#', { qos: 0 }, (err) => {
      if (err) console.error('[tap] subscribe error:', err.message);
      else console.log('[tap] subscribed to # — toggle your process and watch the rows.\n');
    });
  });
  client.on('error', (e: Error) => console.error('[tap] error:', e.message));

  client.on('message', (topic: string, payload: Buffer) => {
    const parts = topic.split('/');
    const msgType = parts[2] ?? '(non-modules)';
    const pubClientId = parts[3] ?? topic;
    let decoded: Record<string, unknown> | undefined;
    if (topic.startsWith('modules/')) {
      try { decoded = cborDecode(payload) as Record<string, unknown>; } catch { /* ignore */ }
    }
    const type = typeof decoded?.type === 'string' ? (decoded!.type as string) : '';
    const source = type === 'MAIN' ? 'sim' : 'board';
    let sensors: string[] = [];
    const r = decoded?.readings;
    if (Array.isArray(r)) sensors = r.map((x) => String((x as Record<string, unknown>)?.sensorId)).filter(Boolean);
    bump(topic.startsWith('modules/') ? source : 'raw', msgType, pubClientId, sensors);
  });

  setInterval(() => {
    const now = Date.now();
    console.log(`\n── ${new Date().toISOString()} ── (rows fading = no recent traffic)`);
    const keys = [...table.keys()].sort();
    if (keys.length === 0) { console.log('  (no messages yet)'); return; }
    for (const k of keys) {
      const row = table.get(k)!;
      const ageMs = now - row.lastTs;
      const fresh = ageMs < 3000 ? '🟢' : ageMs < 10000 ? '🟡' : '⚪️';
      const sample = row.lastSensors.length ? `  sensors=[${row.lastSensors.join(', ')}]` : '';
      console.log(`  ${fresh} ${k}  ×${row.count}  (${Math.round(ageMs / 1000)}s ago)${sample}`);
    }
  }, 2000);
}

main().catch((err) => { console.error(err); process.exit(1); });
