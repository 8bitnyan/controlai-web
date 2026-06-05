#!/usr/bin/env tsx
/**
 * Remediate a Broker pool whose daemon site is permanently `orphaned`
 * (undeletable via API) and therefore rejected by the live broker with
 * `tlsv1 alert unknown ca` (TLS alert 48).
 *
 * Because the orphaned daemon site cannot be deleted (its slug is squatted
 * forever), this creates a BRAND-NEW daemon site under a unique slug, of the
 * broker's own kind, and rebinds the SAME Broker DB row to it.
 *
 * What it does for the target broker (id flag, default = System Defaults):
 *   1. Snapshots the current row to .slash/workspace/backups/ (timestamped).
 *   2. Resolves the tenant Domain from the daemon.
 *   3. Creates a new daemon site (unique slug) of `--kind` (default mosquitto)
 *      and verifies it reports `active`.
 *   4. Mints a fresh cert under the NEW (tenant, site) → { cert_pem, key_pem, ca_pem }.
 *   5. Atomically rebinds the SAME Broker row: controlaiSiteId + tlsServername
 *      + mqttCert/mqttKey/mqttCa (ENCRYPTED). Devices keyed off this broker are
 *      untouched (Device.brokerId stays the DB cuid).
 *
 * SAFETY: dry-run by default. Pass --apply to write. Never deletes anything.
 *
 * Usage:
 *   tsx scripts/remediate-broker-binding.ts \
 *     --broker cmptip6cb000dr9bdvco65uby \
 *     [--kind mosquitto] [--apply]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '../packages/db/node_modules/@prisma/client';
import { decryptToken, encryptToken } from '../packages/api/src/lib/crypto';
import { buildTlsServername } from '../packages/api/src/lib/tenant-id';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const BROKER_ID = arg('broker') ?? 'cmptip6cb000dr9bdvco65uby'; // System Defaults
const KIND = arg('kind') ?? 'mosquitto';
const APPLY = process.argv.includes('--apply');

type DaemonTenant = { ID: string; Domain: string };
type DaemonSite = { ID?: string; id?: string; Status?: string; status?: string };
type Mint = { cert_pem: string; key_pem: string; ca_pem: string };

function uniqueSlug(): string {
  // daemon constraint: ^[a-z][a-z0-9-]{0,40}$
  const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  return `srb-${suffix}`.slice(0, 41);
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const broker = await prisma.broker.findUnique({
      where: { id: BROKER_ID },
      include: { site: { include: { project: { include: { instance: true } } } } },
    });
    if (!broker) throw new Error(`broker ${BROKER_ID} not found`);
    const instance = broker.site.project.instance;
    if (!instance) throw new Error('broker has no ControlaiInstance');
    const baseURL = instance.baseURL.replace(/\/$/, '');
    const token = decryptToken(instance.bearerTokenEnc);
    const tenantId = broker.controlaiTenantId;
    if (!tenantId) throw new Error('broker has no controlaiTenantId');
    const authHeaders = { Authorization: `Bearer ${token}` };

    // ── snapshot ──────────────────────────────────────────────────────────
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDir = join(process.cwd(), '.slash/workspace/backups');
    mkdirSync(backupDir, { recursive: true });
    const backupPath = join(backupDir, `broker-${BROKER_ID}-pre-remediate-${stamp}.json`);
    writeFileSync(backupPath, JSON.stringify(broker, null, 2));
    console.log(`[snapshot] wrote ${backupPath}`);

    // ── resolve tenant domain ────────────────────────────────────────────
    const tenantsResp = await fetch(`${baseURL}/v1/tenants`, { headers: authHeaders });
    if (!tenantsResp.ok) throw new Error(`GET /v1/tenants → ${tenantsResp.status}`);
    const tenants = (await tenantsResp.json()) as DaemonTenant[];
    const tenant = tenants.find((t) => t.ID === tenantId);
    if (!tenant) throw new Error(`tenant ${tenantId} not found on daemon`);
    const tenantDomain = tenant.Domain;

    console.log('\n[plan]');
    console.log(`  broker         : ${broker.id} (${broker.name})`);
    console.log(`  current site   : ${broker.controlaiSiteId} (orphaned/undeletable)`);
    console.log(`  new site kind  : ${KIND}`);
    console.log(`  tenant domain  : ${tenantDomain}`);

    if (!APPLY) {
      console.log('\n[dry-run] would create a new active ' + KIND + ' site + rebind. Re-run with --apply.');
      return;
    }

    // ── create a NEW daemon site (unique slug) ───────────────────────────
    const slug = uniqueSlug();
    const createResp = await fetch(`${baseURL}/v1/tenants/${tenantId}/sites`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, broker_kind: KIND, throughput: 'low', direction: 'uni', payload_codec: 'cbor' }),
    });
    if (!createResp.ok) throw new Error(`createSite → ${createResp.status} ${await createResp.text()}`);
    const created = (await createResp.json()) as DaemonSite;
    const newSiteId = created.ID ?? created.id;
    if (!newSiteId) throw new Error('createSite returned no id');
    console.log(`[create] new site ${newSiteId} (slug=${slug})`);

    // ── verify active (poll up to ~15s) ──────────────────────────────────
    let status = '';
    for (let i = 0; i < 5; i++) {
      const sResp = await fetch(`${baseURL}/v1/tenants/${tenantId}/sites/${newSiteId}`, { headers: authHeaders });
      if (sResp.ok) {
        const s = (await sResp.json()) as DaemonSite;
        status = (s.Status ?? s.status ?? '').toLowerCase();
        if (status === 'active') break;
      }
      await new Promise((r) => setTimeout(r, 3000));
    }
    if (status !== 'active') throw new Error(`new site ${newSiteId} did not become active (status=${status || 'unknown'})`);
    console.log(`[verify] new site ${newSiteId} is active`);

    // ── mint fresh cert under the new (tenant, site) ─────────────────────
    const mintResp = await fetch(`${baseURL}/v1/tenants/${tenantId}/sites/${newSiteId}/pki/certs`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ gateway: 'mqtt-bridge' }),
    });
    if (!mintResp.ok) throw new Error(`mint → ${mintResp.status} ${await mintResp.text()}`);
    const mint = (await mintResp.json()) as Mint;
    if (!mint.cert_pem || !mint.key_pem || !mint.ca_pem) {
      throw new Error('mint response missing cert_pem/key_pem/ca_pem — refusing partial identity');
    }

    const newServername = buildTlsServername(newSiteId, tenantId, tenantDomain);

    // ── atomic rebind of the SAME broker row ─────────────────────────────
    await prisma.broker.update({
      where: { id: broker.id },
      data: {
        controlaiSiteId: newSiteId,
        tlsServername: newServername,
        mqttCert: encryptToken(mint.cert_pem),
        mqttKey: encryptToken(mint.key_pem),
        mqttCa: encryptToken(mint.ca_pem),
      },
    });
    console.log(`\n[apply] rebound broker ${broker.id} → ${newSiteId}`);
    console.log(`        tlsServername = ${newServername}`);
    console.log('        Restart mqtt-bridge to pick up the change.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error('[remediate] FAILED:', e instanceof Error ? e.message : e);
  process.exit(1);
});
