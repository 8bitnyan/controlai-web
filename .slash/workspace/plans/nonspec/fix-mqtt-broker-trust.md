# Fix: MQTT broker `unknown_ca` (alert 48) + per-site PKI robustness

## Summary

The **System Defaults** pool (`cmptip6cb`) fails its TLS handshake (`tlsv1 alert
unknown ca`) because it is bound to daemon site **`ste_s9877d1c0`**, which is
**`orphaned`** on the daemon. The live EMQX broker only serves site
**`ste_s327c413d`** and trusts only that site's CA, so it rejects the System
Defaults client cert (which is signed by `ste_s9877d1c0`'s CA). **A freshly
minted cert under the orphaned site fails identically** — this is a binding
problem, not a stale-cert problem.

This plan (1) restores the live connection by rebinding + re-minting, and (2)
lands three robustness fixes so this class of failure is caught automatically and
the per-(tenant, site) PKI model scales to per-org daemon tenants.

## Live forensics (established, not assumed)

```mermaid
flowchart TD
  SD["System Defaults  cmptip6cb"] -->|controlaiSiteId| S9["ste_s9877d1c0<br/>mosquitto · ORPHANED"]
  SD -->|connects mqtts :8883| EMQX["EMQX serves ONLY ste_s327c413d<br/>trusts only s327c413d CA"]
  S9 -.cert signed by.-> CA9["controlai-…-ste_s9877d1c0-ca"]
  EMQX -->|cert from unknown CA| X["alert 48 unknown_ca"]
```

- Daemon has one tenant `tnt_factory-qa-unclaimed`; CA is issued **per (tenant, site)**.
- Server cert CN for the broker = `ste_s327c413d-…tnt_factory-qa-unclaimed.factory-qa-unclaimed.43-203-6-179.sslip.io`.
  **→ the current `${siteId}.${tenantId}.${domain}` SNI format is CORRECT and must be preserved.**
- A fresh mint under the **active** site `ste_s327c413d` handshakes successfully on every SNI variant.

## Part 1 — Live remediation (script; run against prod after review)

Target: rebind System Defaults to the active EMQX site and re-mint its identity.

`scripts/remediate-broker-binding.ts` (new), idempotent, dry-run by default:
1. Snapshot the current `System Defaults` Broker row to `.slash/workspace/backups/` (timestamped JSON).
2. `POST /v1/tenants/tnt_factory-qa-unclaimed/sites/ste_s327c413d-6598-4a46-8743-96c73d599f8d/pki/certs` to mint a fresh `{cert_pem, key_pem, ca_pem}`.
3. Update the Broker row **atomically**:
   - `controlaiSiteId = ste_s327c413d-6598-4a46-8743-96c73d599f8d`
   - `mqttCert = encryptToken(cert_pem)`, `mqttKey = encryptToken(key_pem)`, `mqttCa = encryptToken(ca_pem)`
   - `tlsServername = buildTlsServername(siteId, tenantId, tenantDomain)` (must equal the active site's SNI, matching the server cert CN)
4. Print a verification line; require `--apply` to actually write (otherwise dry-run).
5. Operator runs it; then restart `mqtt-bridge` and confirm the pool subscribes with no `unknown_ca`.

> Decision: System Defaults will share the active site identity with System Root for now. This is TLS-valid and unblocks the incident; a distinct mosquitto site can be reprovisioned daemon-side later if the two pools must diverge.

## Part 2 — Code robustness fixes (this repo)

### A. Tenant-id / SNI normalization helper  *(consistency only — DO NOT change SNI output)*
- New `packages/api/src/lib/tenant-id.ts`:
  - `canonicalizeDaemonTenantId(id)` — pass-through for `tnt_*`; maps any legacy bare `factory-qa-unclaimed` → daemon's canonical `tnt_factory-qa-unclaimed` (daemon accepts both; we standardize on prefixed).
  - `buildTlsServername(siteId, tenantId, tenantDomain)` — returns **exactly** `${siteId}.${tenantId}.${tenantDomain}` (current behavior). **Regression test pins the exact string** `ste_s327c413d-6598-4a46-8743-96c73d599f8d.tnt_factory-qa-unclaimed.factory-qa-unclaimed.43-203-6-179.sslip.io`.
- Apply helper at: `apply.ts` (SNI build + tenant path), `gateway.ts`, `apply-executor.ts` (id parse), `admin.ts:25` (use canonical id instead of hardcoded bare). **No behavioral change to the working SNI.**

### C. Persist CA alongside cert (per-broker), use it in the bridge
- Prisma: add nullable `mqttCa String?` to the `Broker` model (table `Site`) + migration.
- Populate **atomically with cert+key** (never partial) wherever a broker cert is minted:
  - `apply.ts` issueCert path + lazy-mint path
  - `systemDefaults.rotateBoardCert`
- `resolve-broker-chain.ts`: add `mqttCa` to the recursive SELECT + `ResolvedBroker` (shared-types) + identity-source carry-through.
- `apps/mqtt-bridge/src/broker-registry.ts`:
  - Use `resolved.mqttCa` (decrypt) as `caCert`. **Remove** the `GET /v1/tenants/{id}/pki/ca` fetch + per-tenant `tenantCaCache` (it's wrong anyway — CA is per-site, not per-tenant).
  - When `mqttCa` present → `mqtt-manager` already sets `rejectUnauthorized:true`. When absent → skip the pool with a clear warning (fail-closed) rather than silently `rejectUnauthorized:false`.

### Guard against orphaned/invalid site bindings
- Before persisting/ærebinding a broker's `controlaiSiteId` (apply commit + rotate paths), fetch the daemon site and reject/warn if it is missing or `status !== 'active'`.
- Surface a typed error so the UI/logs name the orphaned site instead of emitting an opaque `unknown_ca` at connect time.

## Sequencing (avoid coder collisions)

```mermaid
flowchart LR
  P1["Phase 1<br/>schema + mqttCa migration<br/>+ shared-types ResolvedBroker"] --> P2
  P2["Phase 2 (parallel, disjoint files)<br/>A: tenant-id helper + callsites<br/>C: populate paths + resolve-chain + bridge<br/>Guard: site-status preflight"] --> P3
  P3["Phase 3<br/>remediation script + verify"]
```

## Verification

- `lsp_diagnostics` clean on all changed files; typecheck/build pass.
- Unit: `buildTlsServername` exact-string regression; `canonicalizeDaemonTenantId` cases; guard rejects orphaned site.
- Integration/manual: run remediation script (`--apply`), restart mqtt-bridge, confirm logs show System Defaults subscribed with **no** `unknown_ca` and **no** `rejectUnauthorized:false` fallback.
- Handshake proof: `openssl s_client` with the persisted bundle against `:8883` completes (already verified for the active site).

## Explicitly NOT doing

- Not changing the SNI string format (it is correct — proven by the server cert CN).
- Not reprovisioning the orphaned mosquitto listener daemon-side (infra; deferred unless the pools must diverge).
- Not creating a separate `controlai-system` tenant now (daemon currently has one tenant; per-org tenants come with the multi-org rollout this work prepares for).
