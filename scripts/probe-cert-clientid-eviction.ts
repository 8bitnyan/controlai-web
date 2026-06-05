#!/usr/bin/env tsx
/**
 * Decisive test for the "graph freezes when the listener turns on" bug.
 *
 * Hypothesis: the EMQX broker is configured with `peer_cert_as_clientid`, so
 * every connection presenting the SAME System Root certificate is assigned the
 * SAME broker-side clientId (the cert CN). MQTT then evicts the older session
 * when a newer one connects → the mqtt-bridge and the simulator listener fight
 * over one session → the web graph freezes whenever both run.
 *
 * This script opens TWO mTLS connections to the live broker with the SAME
 * System Root cert but DIFFERENT clientId strings, then reports whether opening
 * connection B knocks connection A offline.
 *
 *   EVICTED  → hypothesis CONFIRMED (shared cert = shared clientId, takeover).
 *   COEXIST  → hypothesis REJECTED (both sessions survive; bug is elsewhere).
 *
 * Read-only: subscribes, never publishes. Usage:
 *   bun scripts/probe-cert-clientid-eviction.ts [--broker cmpthcaxd000eqo8s48ljs33n]
 */
import mqtt from '../apps/mqtt-bridge/node_modules/mqtt';
import { PrismaClient } from '../packages/db/node_modules/@prisma/client';
import { resolveBrokerChain } from '../packages/api/src/lib/resolve-broker-chain';
import { decryptToken } from '../packages/api/src/lib/crypto';
import { checkServerIdentity as defaultCheck } from 'node:tls';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const BROKER_ID = arg('broker') ?? 'cmpthcaxd000eqo8s48ljs33n'; // System Root

async function main() {
  const prisma = new PrismaClient();
  const resolved = await resolveBrokerChain(BROKER_ID, prisma);
  await prisma.$disconnect();
  if (!resolved) throw new Error(`could not resolve broker chain for ${BROKER_ID}`);
  if (!resolved.endpoint || !resolved.mqttCert || !resolved.mqttKey || !resolved.mqttCa || !resolved.tlsServername) {
    throw new Error('resolved broker missing endpoint/cert/key/ca/servername');
  }

  const url = resolved.endpoint;
  const servername = resolved.tlsServername;
  const ca = decryptToken(resolved.mqttCa);
  const cert = decryptToken(resolved.mqttCert);
  const key = decryptToken(resolved.mqttKey);
  const checkServerIdentity = (_h: string, peerCert: import('node:tls').PeerCertificate) =>
    defaultCheck(servername, peerCert);

  const tls = { ca, cert, key, rejectUnauthorized: true, servername, checkServerIdentity } as Record<string, unknown>;
  console.log(`[probe] url=${url} servername=${servername}`);
  console.log(`[probe] cert CN (subject):`, (() => {
    const m = cert.match(/CN=([^\/\n,]+)/);
    return m ? m[1] : '(parse-fail)';
  })());

  function open(label: string, clientId: string) {
    const c = mqtt.connect(url, { clientId, clean: true, reconnectPeriod: 0, ...tls });
    c.on('connect', () => console.log(`[${label}] connect (clientId=${clientId})`));
    c.on('error', (e: Error) => console.log(`[${label}] error: ${e.message}`));
    c.on('close', () => console.log(`[${label}] close`));
    c.on('offline', () => console.log(`[${label}] offline`));
    c.on('disconnect', () => console.log(`[${label}] disconnect packet from broker`));
    return c;
  }

  const rnd = Math.random().toString(36).slice(2, 8);
  console.log('\n[probe] opening A...');
  const A = open('A', `probe-A-${rnd}`);

  // wait for A to settle, then open B
  let aClosedAfterB = false;
  let bConnected = false;
  await new Promise((r) => setTimeout(r, 3000));

  console.log('\n[probe] opening B (same cert, different clientId)...');
  A.on('close', () => { if (bConnected) aClosedAfterB = true; });
  const B = open('B', `probe-B-${rnd}`);
  B.on('connect', () => { bConnected = true; });

  await new Promise((r) => setTimeout(r, 5000));

  console.log('\n[probe] ─── VERDICT ───');
  if (aClosedAfterB) {
    console.log('[probe] EVICTED: A was closed right after B connected.');
    console.log('[probe] => peer_cert_as_clientid eviction CONFIRMED. Bridge needs its OWN identity to coexist.');
  } else if (bConnected) {
    console.log('[probe] COEXIST: both A and B held sessions simultaneously.');
    console.log('[probe] => cert-as-clientid eviction REJECTED. The freeze cause is elsewhere.');
  } else {
    console.log('[probe] INCONCLUSIVE: B never connected (TLS/network issue). See errors above.');
  }

  A.end(true);
  B.end(true);
  setTimeout(() => process.exit(0), 500);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
