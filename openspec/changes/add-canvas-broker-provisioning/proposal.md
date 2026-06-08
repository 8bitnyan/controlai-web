---
slash_convergence_launched_at: 2026-06-08T15:28:13.980Z
---
# Change: Canvas-driven broker provisioning (manual, parallel layer)

## Why

Phase 1 shipped a full broker-provisioning library + `provisioning.broker.*` tRPC router, but it is
**only callable by API** — the product (canvas) cannot provision or manage a real broker yet. The
existing canvas broker node still reads the **legacy** `broker.list` and has no way to provision,
start/stop, or deprovision the real EMQX server. This change closes that loop: a user provisions and
manages a real broker **directly from its canvas node**, using the new provisioning layer, **without
touching the legacy daemon/apply flow** (strangler discipline — parallel layer, manual action).

This also delivers the first taste of the n8n payoff: a node whose actions and config form are
**driven by the provisioning module registry**.

## What Changes

- **Link provisioned brokers to canvas nodes** — add `canvasNodeId` (nullable) + supporting indexes
  to the `ProvisionedBroker` model so a canvas broker node can resolve its own provisioned server.
- **Extend the provisioning API** (non-breaking):
  - `provisioning.broker.provision` accepts an optional `canvasNodeId` and persists it on the
    `ProvisionedBroker` record.
  - `provisioning.broker.list` supports filtering by `canvasNodeId` (and resolves `projectId` from
    the canvas's Site/SiteGroup context).
- **Canvas broker node provisioning panel** (`broker-node.tsx` + a node detail/config surface):
  - Resolve the bound `ProvisionedBroker` via `provisioning.broker.list` (new layer), showing real
    `ProvisionStatus` (PROVISIONING / RUNNING / STOPPED / FAILED / DELETED).
  - **Manual Provision action** that opens a **module-driven config form** (fields generated from the
    selected module's `configSchema`, EMQX as the first concrete form) and calls
    `provisioning.broker.provision`.
  - Lifecycle controls: **Start / Stop / Deprovision** (+ health/status readout) calling the
    corresponding `provisioning.broker.*` procedures.
- **Module catalog in the UI** — the node's module choice comes from `provisioning.modules.list`
  (filtered to `mqtt/*`), so future modules appear without node code changes.

This change does **not** modify `apply.ts` / `synthesizePlan` / the controlai daemon flow
(**non-BREAKING**, parallel layer).

## Impact

- Affected specs: `broker-provisioning` (ADDED requirements: canvas linkage + canvas UI)
- Affected code:
  - `packages/db/prisma/schema.prisma` — `ProvisionedBroker.canvasNodeId` + index (one migration)
  - `packages/api/src/routers/provisioning.ts` — `provision` accepts/persists `canvasNodeId`;
    `broker.list` filter by `canvasNodeId`; resolve `projectId` from Site context
  - `apps/web/components/canvas/nodes/broker-node.tsx` + node config/detail dialog — provisioning
    panel, module-driven form, lifecycle actions
  - `.slash/design/` — extend design docs for the node provisioning panel (Interface-Designer)
- Out of scope: storage/ingest/device nodes; apply-flow integration; auto-provisioning; Mosquitto/
  Kafka forms (modules remain stubs).