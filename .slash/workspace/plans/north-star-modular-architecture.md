---
plan_status: approved
last_updated: 2026-06-08T09:01:54.325Z
---
# North Star: Modular Capability Architecture & Strangler Migration

**Status:** living strategy doc
**Author:** mad-agent
**Date:** 2026-06-08
**Decision:** Strangler-fig (incremental) migration — **no big-bang rewrite**. Keep the repo, build a
clean modular core inside it, migrate one capability/screen/table at a time, retire old code as each
slice lands. The product stays shippable throughout.

---

## 1. Vision

Everything that can be represented as a **node** becomes an independent, API-driven **capability
package** built on a shared **provisioning kernel** — an n8n-style architecture. The web app (and a
future visual node layer) composes the product by calling these packages' APIs.

```mermaid
flowchart TD
    K["@controlai-web/provisioning-kernel<br/>registry · ProvisioningModule · ProjectContext"]
    BR["broker-provisioning<br/>mqtt/emqx, mqtt/mosquitto, kafka"]
    ST["storage-provisioning<br/>storage/s3, storage/neon, storage/supabase"]
    IN["ingest-provisioning<br/>ingest/mqtt-bridge, ingest/stream"]
    DV["device-provisioning<br/>device/gateway, device/sensor"]
    K --> BR & ST & IN & DV
    BR & ST & IN & DV --> ORC["orchestrator<br/>(graph apply over module lifecycles)"]
    ORC --> TRPC["tRPC provisioning.* (internal API)"]
    TRPC --> APP["web app screens"]
    TRPC -.future.-> NODE["visual node layer<br/>(palette = modules.list)"]
```

**Invariants every capability package follows:**
- Depends only on `@controlai-web/provisioning-kernel` (+ db / aws-sdk), never on each other.
- Registers modules with id `"<category>/<implementation>"`.
- Implements the full lifecycle: `provision/start/stop/status/healthCheck/update/deprovision`.
- Receives the capability-neutral `ProjectContext`; capability knobs live in the Zod `config`.
- Core functions are transport-agnostic so tRPC **and** a future node layer call the same code.
- Persists state in its **own** Prisma model(s), parallel to legacy tables until cutover.

---

## 2. Capability inventory (from today's 22 routers)

| Today (router / app) | Becomes | Phase |
|---|---|---|
| `broker`, `instance`, `apply`(broker parts), `Ec2ContainerProvisioner` | **broker-provisioning** (`mqtt/emqx` …) | 1 |
| `tsdb-direct-driver`, (S3 presign in api), Neon, Supabase | **storage-provisioning** (`storage/s3`, `storage/neon`, `storage/supabase`) | 2 |
| `apps/mqtt-bridge`, `apps/stream-service`, `stream`, `telemetry`(ingest side) | **ingest-provisioning** (`ingest/mqtt-bridge`, `ingest/stream`) | 3 |
| `device`, `gateway`, `deviceType`, `incomingDevice`, `devicePlacement`, `apps/simulator` | **device-provisioning** (reuses existing deviceType registry) | 4 |
| `apply`, `nodeConfig` | **orchestrator** (graph apply over module lifecycles) | 5 |
| `org`, `project`, `site`, `admin`, `audit`, `systemDefaults` | **platform core** (stays; trimmed to identity/tenancy/audit) | cross-cutting |
| `dashboard`, `projectDashboard`, `floorPlan`, `building` | **UI rebuild** on new APIs + module-driven node palette | 6 |

> Note: `org/project/site/auth/audit` are **not** node-representable; they remain the platform
> substrate that hosts capabilities. `project`/`site` may be reshaped but are not "modules".

---

## 3. Strangler migration phases

```mermaid
gantt
    title Strangler migration (capability-by-capability)
    dateFormat X
    axisFormat %s
    section Foundation
    Phase 0 kernel + broker spec (DONE)      :done, 0, 1
    Phase 1 broker-provisioning + NLB        :1, 2
    section Capabilities
    Phase 2 storage-provisioning             :2, 3
    Phase 3 ingest-provisioning              :3, 4
    Phase 4 device-provisioning              :4, 5
    section Cutover
    Phase 5 orchestrator (replace apply)     :5, 6
    Phase 6 UI rebuild + node palette        :6, 7
    Phase 7 DB consolidation / drop legacy   :7, 8
```

**Phase 0 — Foundation (DONE).** `provisioning-kernel` contract + `broker-provisioning` reference
spec authored (`openspec/changes/add-broker-provisioning-library`).

**Phase 1 — broker-provisioning.** Implement kernel + EMQX module end-to-end, add NLB, `ProvisionedBroker`
model. Parallel to legacy daemon/apply (no removal yet). *Exit:* a broker can be provisioned through
`provisioning.broker.*` and reached over MQTT via NLB.

**Phase 2 — storage-provisioning.** New package; modules for S3 / Neon / Supabase as long-term
storage connectors. Mostly independent of brokers → low-risk second proof of the pattern. *Exit:*
a project can attach a storage target via API; TSDB writes can target it.

**Phase 3 — ingest-provisioning.** Wrap `mqtt-bridge` / `stream-service` as ingest modules with the
same lifecycle (provision an ingest worker bound to a broker + storage). *Exit:* ingest pipeline is
provisioned/managed via API, not manual deploy.

**Phase 4 — device-provisioning.** Fold `device`/`gateway`/`deviceType`/`simulator` into a device
capability package; reuse the existing device-type registry (already a registry pattern). *Exit:*
device lifecycle runs through the kernel.

**Phase 5 — orchestrator (the big cutover).** Rebuild `apply`/`nodeConfig` as a **graph orchestrator**
that drives module lifecycles instead of the single controlai daemon. The canvas graph maps node →
module. This is where the legacy daemon path is finally replaced. *Exit:* Apply provisions a full
project (brokers + storage + ingest + devices) via modules; daemon path is deprecated.

**Phase 6 — UI rebuild.** Screen-by-screen replacement against the new APIs. The node palette is
generated from `provisioning.modules.list` (n8n-like). Old pages replaced behind routes/flags.

**Phase 7 — DB consolidation.** Once every capability is on its own model and the orchestrator is
live, deprecate then drop legacy tables (daemon-centric `ControlaiInstance` tenant/site coupling,
old `Broker`/`Site` fields superseded by capability models). Final schema reflects the modular world.

---

## 4. DB migration strategy (how "full overhaul" stays safe)

Each phase is **additive first, destructive last**:

```mermaid
flowchart LR
    A[New capability model<br/>alongside legacy] --> B[Dual-write / backfill<br/>where data overlaps]
    B --> C[Switch reads to new model]
    C --> D[Deprecate legacy fields<br/>stop writes]
    D --> E[Drop legacy table/columns<br/>end of phase]
```

- Never drop a table in the same migration that adds its replacement.
- Prisma migrations per phase; each reversible until the drop step.
- Capability models are isolated (e.g. `ProvisionedBroker`), so a phase can ship without touching
  others.

## 5. UI migration strategy

- New screens consume the new tRPC `provisioning.*` and capability routers only.
- The canvas **node palette is data-driven** from `modules.list` — adding a module package makes a
  new node appear with no UI code change (the n8n payoff).
- Replace per-route; keep old pages mounted until the new one reaches parity; flip the route.
- Shared design system (`.slash/design/`) when UI rebuild starts (Phase 6) — Interface-Designer
  owns it before Coders implement.

## 6. Coexistence & safety rules

- Legacy daemon/apply keeps working until Phase 5 explicitly replaces it.
- A capability is "migrated" only when: new package shipped + reads switched + legacy writes stopped
  + tests green + (eventually) legacy dropped.
- Every phase is its own OpenSpec change following the Phase-1 reference. No phase bundles >1
  capability's destructive step.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Pattern drift across packages | Phase 1 is the canonical reference; kernel enforces the contract |
| Two systems live at once (cost/complexity) | Time-box each phase; drop legacy at phase end |
| Orchestrator (Phase 5) is the hardest | Do it only after 3 capabilities prove the kernel; reuse battle-tested apply edge-cases as a checklist |
| DB drift / data loss | Additive-first migrations; backfill + dual-write; drop last |
| Scope creep into "rewrite everything now" | Strangler discipline: one slice at a time, always shippable |

## 8. Immediate next steps

1. (Optional) Populate `openspec/project.md` with these conventions so every future change aligns.
2. Implement **Phase 1** (`add-broker-provisioning-library`) in a fresh session.
3. After Phase 1 lands, scaffold **Phase 2** (`add-storage-provisioning-library`) as a new OpenSpec
   change reusing the kernel.