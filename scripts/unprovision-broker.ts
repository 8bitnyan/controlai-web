#!/usr/bin/env tsx
/**
 * Unprovision a Broker pool: null out its mqttCert / mqttKey / mqttCa so the
 * fail-closed mqtt-bridge SKIPS it cleanly (no TLS handshake, no error spam,
 * no duplicate pool subscription). Reversible: the full prior row is snapshotted
 * to .slash/workspace/backups/ before the write.
 *
 * Use when a broker node has no real reachable broker on the daemon (e.g. a
 * mosquitto canvas node on an EMQX-only daemon) and should simply be dormant.
 *
 * SAFETY: dry-run by default. Pass --apply to write. Never deletes the row.
 *
 * Usage:
 *   bun scripts/unprovision-broker.ts --broker cmptip6cb000dr9bdvco65uby [--apply]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '../packages/db/node_modules/@prisma/client';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const BROKER_ID = arg('broker') ?? 'cmptip6cb000dr9bdvco65uby'; // System Defaults
const APPLY = process.argv.includes('--apply');

async function main() {
  const prisma = new PrismaClient();
  try {
    const broker = await prisma.broker.findUnique({ where: { id: BROKER_ID } });
    if (!broker) throw new Error(`broker ${BROKER_ID} not found`);

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = join(process.cwd(), '.slash/workspace/backups');
    mkdirSync(dir, { recursive: true });
    const backupPath = join(dir, `broker-${BROKER_ID}-pre-unprovision-${stamp}.json`);
    writeFileSync(backupPath, JSON.stringify(broker, null, 2));

    console.log(`[unprovision] broker ${BROKER_ID} (${broker.name})`);
    console.log(`[unprovision]   mqttCert: ${broker.mqttCert ? 'set' : 'null'} -> null`);
    console.log(`[unprovision]   mqttKey:  ${broker.mqttKey ? 'set' : 'null'} -> null`);
    console.log(`[unprovision]   mqttCa:   ${broker.mqttCa ? 'set' : 'null'} -> null`);
    console.log(`[unprovision]   snapshot: ${backupPath}`);

    if (!APPLY) {
      console.log('\n[unprovision] DRY RUN — pass --apply to write.');
      return;
    }

    await prisma.broker.update({
      where: { id: BROKER_ID },
      data: { mqttCert: null, mqttKey: null, mqttCa: null },
    });
    console.log('\n[unprovision] APPLIED. Restart/auto-reload the mqtt-bridge to drop the pool.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
