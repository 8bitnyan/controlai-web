---
slash_convergence_launched_at: 2026-06-08T11:58:00.100Z
---
# Change: Modular provisioning kernel + broker-provisioning library (mqtt/emqx)

## Why

The platform is moving toward an n8n-style architecture where **everything that can be
represented as a node is a separately-packaged, API-driven capability** (brokers, devices,
long-term storage connectors such as S3/Neon/Supabase, ingest, …). Today, AWS daemon
provisioning is entangled inside `packages/api` (`instance-provisioner.ts`, `apply.ts`) with a
single shared controlai daemon hosting multi-tenant sites. There is no reusable, capability-
neutral provisioning contract that future modules can follow, and there is no way to provision a
real per-tenant broker server (EMQX/Mosquitto/Kafka) from a clean library API.

This change establishes the **reference pattern** for that modular future: a shared provisioning
kernel plus the first concrete capability library (broker provisioning), with `mqtt/emqx` fully
implemented. All later capabilities (device, storage, ingest) will be separate changes that reuse
this kernel.

## What Changes

- **NEW capability `provisioning-kernel`** — a capability-neutral provisioning contract:
  - `@controlai-web/provisioning-kernel` package: a typed module registry (`register`/`get`/`list`),
    a `ProvisioningModule` interface with a full lifecycle (`provision`/`start`/`stop`/`status`/
    `healthCheck`/`update`/`deprovision`), a capability-neutral `ProjectContext`, and per-module
    Zod `configSchema`.
  - Module id convention `"<category>/<implementation>"` (e.g. `mqtt/emqx`) — maps directly to the
    `/mqtt/emqx` namespace idea.
- **NEW capability `broker-provisioning`** — the first concrete library built on the kernel:
  - `@controlai-web/broker-provisioning` package with modules `mqtt/emqx` (**fully implemented**),
    `mqtt/mosquitto` (**stub** — registered with config schema, `provision` throws NotImplemented),
    and `kafka` (**stub**).
  - `mqtt/emqx`: provisions a real single-node EMQX 5.x container on the existing ECS cluster,
    exposes MQTT over a new NLB, manages dynamic auth/ACL via the EMQX REST API, and persists
    state in a new `ProvisionedBroker` Prisma model.
  - tRPC `provisioning` router exposing module catalog + broker lifecycle (internal API surface a
    future node layer can call).
- **NEW Prisma model `ProvisionedBroker`** (+ `ProvisionStatus` enum) — runtime handles and state,
  kept **separate** from the existing `Broker`/`Site` model (parallel layer, no migration).
- **Infra (CDK)** — add a **NetworkLoadBalancer (L4)** with TCP listeners on 1883/8883 and a
  per-broker target-group registration path; add daemon SG inbound rules from the NLB; export new
  SSM parameters. Existing ALB/Caddy (L7) is untouched.
- **Credentials** — reuse the existing KMS + AWS Secrets Manager pattern for broker certs/tokens.

This change does **not** modify or replace the existing controlai daemon / `apply` flow
(parallel layer, **non-BREAKING**).

## Impact

- Affected specs: `provisioning-kernel` (new), `broker-provisioning` (new)
- Affected code:
  - New packages: `packages/provisioning-kernel/`, `packages/broker-provisioning/`
  - `packages/db/prisma/schema.prisma` — add `ProvisionedBroker` + `ProvisionStatus`
  - `packages/api` — new `provisioning` tRPC router; generalize/wrap reusable ECS orchestration
    from `src/lib/instance-provisioner.ts` without changing existing signatures
  - `packages/infra/lib/ingress-stack.ts`, `packages/infra/bin/cdk.ts` — NLB + SSM params
- Strategic context: this is the reference implementation for an eventual modular rebuild of every
  node-representable capability. Future capabilities are separate changes reusing
  `provisioning-kernel`.