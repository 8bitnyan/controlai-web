## Context

- Phase 1 (`add-broker-provisioning-library`) shipped: `@controlai-web/provisioning-kernel`,
  `@controlai-web/broker-provisioning` (EMQX fully implemented; Mosquitto/Kafka stubs),
  `ProvisionedBroker` model, and `provisioning.broker.*` tRPC router. Verified landed in git
  (`merge: broker provisioning library`).
- The canvas broker node (`apps/web/components/canvas/nodes/broker-node.tsx`) already renders and
  shows a "Provisioned" badge, but it queries the **legacy** `trpc.broker.list` and matches by
  `canvasNodeId` — it is not connected to the new provisioning layer.
- `provisioning.broker.provision` input is `{ orgId, projectId, moduleId, env, subdomain, config }`
  and returns `{ handles, provisionedBroker }`. Lifecycle calls take `{ orgId, projectId,
  provisionedBrokerId }`. `ProvisionedBroker` has no `canvasNodeId` today.
- Canvas context (`useCanvasContext`) provides `orgId` + `siteGroupId` (a Site), not `projectId`.
- A design system exists under `.slash/design/` (`DESIGN.md`, `broker-creation-modal.md`,
  `brokers-tab.md`, `multi-site-canvas.md`, …).

## Goals / Non-Goals

**Goals**
- Provision + manage a real EMQX broker from its canvas node (manual action).
- Connect the node to the new `provisioning.*` layer; show real `ProvisionStatus`.
- Module-driven config form + module catalog so future modules need no node code changes.
- Keep legacy daemon/apply untouched (parallel layer).

**Non-Goals**
- Auto-provisioning via apply / `synthesizePlan`.
- Storage / ingest / device canvas nodes (future changes).
- Mosquitto / Kafka config forms (stubs only).
- Migrating the legacy `broker.list` "Provisioned" badge away (can coexist; optional follow-up).

## Decisions

### Decision 1 — Link via `ProvisionedBroker.canvasNodeId`
- Add `canvasNodeId String?` to `ProvisionedBroker` + index `[orgId, projectId, canvasNodeId]`.
- A canvas node resolves "my broker" by `provisioning.broker.list({ projectId, canvasNodeId })`.
- Nullable: API-only provisions (no canvas) remain valid.

### Decision 2 — Resolve `projectId` from canvas Site context
- The canvas operates on a `siteGroupId` (Site). The node panel resolves the owning `projectId` via
  the Site → Project relation (a small query or an extension to `useCanvasContext`).
- `provision` is then called with the resolved `projectId` + the node's `canvasNodeId`.

### Decision 3 — Module-driven config form (EMQX first)
- The form fields are generated from the chosen module's `configSchema` exposed by
  `provisioning.modules.list`. MVP renders the EMQX schema (imageTag, tlsEnabled, cert fields, cpu,
  memory, throughputTier) with sensible defaults; unknown future schemas fall back to a generic
  schema-driven renderer.
- `subdomain` is derived (e.g. from project slug + node id) unless the user overrides.

### Decision 4 — Lifecycle UI = thin wrappers over `provisioning.broker.*`
- Provision / Start / Stop / Deprovision buttons map 1:1 to the router procedures.
- Status + health come from `provisioning.broker.status` / `healthCheck`; node badge reflects
  `ProvisionStatus`.
- Destructive actions (Deprovision) require confirmation per existing design conventions.

### Decision 5 — Parallel layer, no apply changes
- Nothing in `apply.ts` / `synthesizePlan` / daemon client changes. The provisioning panel is
  additive UI + additive API field. Legacy badge may remain until a later cleanup.

## Risks / Trade-offs

| Risk | Mitigation |
|---|---|
| Two "provisioned" signals (legacy `broker.list` vs new `provisioning.*`) confuse UX | Panel clearly labels the new provisioning state; legacy badge optional-remove follow-up |
| `projectId` resolution from Site adds a query | Cache in canvas context; single lookup per canvas load |
| Generic schema-driven form complexity | MVP hardcodes EMQX fields; generic fallback is best-effort |
| Async provision latency in UI | Reflect `provisionProgress`/status with polling, mirroring existing node status patterns |

## Migration Plan

- Additive: one Prisma migration (`canvasNodeId` + index), additive API field, additive UI.
- Rollback: drop the column, revert the router field, remove the panel. No impact on existing
  brokers, the legacy badge, or apply.

## Open Questions

- Should the legacy `broker.list` "Provisioned" badge be removed now or in a later cleanup? (Lean:
  later — keep this change additive.)
- One ProvisionedBroker per canvas node (1:1) — enforce via unique index, or allow history? (Lean:
  soft 1:1, no unique constraint, newest active wins.)
