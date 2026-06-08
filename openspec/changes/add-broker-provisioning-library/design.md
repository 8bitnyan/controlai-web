## Context

The product is converging on an **n8n-style modular architecture**: every node-representable
capability becomes an independent, API-driven library package. The user has explicitly stated the
intent to modularize *everything*, rebuilding existing functionality where necessary, so the
project can be composed and extended modularly.

Current state (from investigation):
- `packages/api/src/lib/instance-provisioner.ts` provisions a **single shared controlai daemon**
  per org on AWS ECS (EC2 launch type) via `Ec2ContainerProvisioner` (ECS task/service + Secrets
  Manager + KMS + CloudMap + Caddy L7 route). `apply.ts` then creates tenants/sites *inside* that
  daemon over HTTP (`callDaemon` → `/v1/tenants`, `/v1/tenants/:id/sites`).
- `packages/runtime-drivers` already has a **registry pattern** (`registerBrokerDriver` with id +
  `displayName` + `supportedSiteCapabilities` + Zod `configSchema` + `factory`). Driver transport
  methods (connect/subscribe/publish) are mostly **stubs**; real transport lives in `apps/*`.
- Infra is **L7 only** (ALB + Caddy). MQTT is raw TCP and **cannot** be routed by ALB/Caddy — a
  NetworkLoadBalancer (L4) is required. Daemon SG currently has egress 443/1883/8883 but **no
  inbound** MQTT exposure.
- ECS infra is parameterized via SSM (`/controlai/infra/*`). Monorepo packages are `@controlai-web/*`,
  built with `tsup`, tested with `vitest`, typed against `tsconfig.base.json`.

Research references (saved under `.slash/workspace/research/`):
- `broker-emqx-ecs.md` — EMQX 5.x container/env/TLS/REST/health/NLB.
- `broker-mosquitto-kafka-ecs.md` — Mosquitto (no REST API) + Kafka `advertised.listeners` problem.
- `n8n-node-registry-patterns.md` — `INodeType`/credentials/registry patterns + recommended TS
  module interface.

## Goals / Non-Goals

**Goals**
- Establish a **capability-neutral provisioning kernel** that all future modules reuse.
- Ship **broker-provisioning** as the first concrete library; `mqtt/emqx` fully working
  end-to-end (provision → expose → manage → deprovision).
- Keep the existing daemon/apply flow **untouched** (parallel layer, low risk).
- Reuse existing ECS orchestration, KMS + Secrets Manager, and SSM parameterization.

**Non-Goals**
- device / storage / ingest modules (separate future changes using the same kernel).
- Real provisioning for `mqtt/mosquitto` and `kafka` (registered as stubs only).
- Modifying/replacing the controlai daemon or `apply.ts`.
- Linking/migrating the existing `Broker`/`Site` model to `ProvisionedBroker`.
- Frontend UI for provisioning (separate change).

## Decisions

### Decision 1 — Two packages: kernel + first capability
- `@controlai-web/provisioning-kernel`: registry + `ProvisioningModule` interface + `ProjectContext`
  + result/status types + Zod helpers. **Transport-agnostic, pure TS.**
- `@controlai-web/broker-provisioning`: depends on the kernel; contains the broker modules.
- **Why separate now (not extract later):** the explicit modular intent. The kernel must not import
  anything broker-specific so device/storage/ingest can depend on it cleanly.
- Alternatives: (a) single package, extract kernel later — rejected, encourages broker-coupling in
  the shared contract; (b) fold into `runtime-drivers` — rejected, provisioning (lifecycle of a
  server) is a different concern from transport (moving messages).

### Decision 2 — `ProvisioningModule` lifecycle contract
```ts
type ProvisionRef = { id: string }; // persisted handle (ProvisionedBroker.id)

interface ProvisioningModule<TConfig = unknown> {
  readonly id: string;            // "mqtt/emqx"  ("<category>/<implementation>")
  readonly category: string;      // "mqtt"
  readonly implementation: string;// "emqx"
  readonly displayName: string;
  readonly configSchema: z.ZodType<TConfig>;
  provision(ctx: ProjectContext, config: TConfig): Promise<ProvisionResult>;
  start(ctx: ProjectContext, ref: ProvisionRef): Promise<void>;
  stop(ctx: ProjectContext, ref: ProvisionRef): Promise<void>;
  status(ctx: ProjectContext, ref: ProvisionRef): Promise<StatusResult>;
  healthCheck(ctx: ProjectContext, ref: ProvisionRef): Promise<HealthResult>;
  update(ctx: ProjectContext, ref: ProvisionRef, config: TConfig): Promise<ProvisionResult>;
  deprovision(ctx: ProjectContext, ref: ProvisionRef): Promise<void>;
}
```
- `provision` returns runtime handles (ECS service name, task ARN, endpoint host, ports, NLB target
  group ARN, secret ARN) that the caller persists into `ProvisionedBroker`.
- Mirrors `BrokerDriverInstance` shape (familiar to the codebase) but lifecycle-focused.

### Decision 3 — Capability-neutral `ProjectContext`
```ts
interface ProjectContext {
  orgId: string;
  projectId: string;
  env: 'prod' | 'staging' | 'dev';
  subdomain: string;                       // endpoint naming
  resourceHints?: Record<string, unknown>; // free bag: throughput/retention/sizing, module-interpreted
  secrets: SecretResolver;                 // KMS + Secrets Manager injection
}
```
- **No broker-specific fields** — device/storage/ingest modules receive the same context. Module-
  specific knobs live in `config` (validated by the module's Zod schema).
- `resourceHints` lets `mqtt/emqx` reuse existing `throughputTier`/`retentionPeriod` semantics
  without leaking them into the shared type.

### Decision 4 — Registry keyed by `"<category>/<implementation>"`
- `register(module)`, `get(id)`, `list({ category? })`. Duplicate ids throw (mirrors
  `registerBrokerDriver`). `parseModuleId("mqtt/emqx") → { category, implementation }`.
- Side-effect registration on import (modules/index.ts aggregator), as runtime-drivers does.

### Decision 5 — `mqtt/emqx` implementation
- ECS task def: `emqx/emqx:5.10`, `EMQX_CLUSTER__DISCOVERY_STRATEGY=singleton`, listeners 1883 +
  8883(TLS), `GET /status` health.
- TLS/mTLS: cert/key/CA stored in Secrets Manager (KMS-encrypted), injected via `file://`;
  `verify_peer` + `fail_if_no_peer_cert` for mTLS.
- Dynamic auth/ACL: EMQX REST `/api/v5` (HTTP Basic API key) to create per-project users + ACLs;
  AuthZ `no_match=deny`.
- Network: register the task in a per-broker **NLB target group** on 1883/8883.
- Reuse the ECS/Secrets/CloudMap orchestration currently in `Ec2ContainerProvisioner` by extracting
  a reusable helper (or wrapping it) **without changing existing daemon-path signatures**.

### Decision 6 — `ProvisionedBroker` Prisma model (separate from `Broker`)
- Fields per plan §5: ids (org/project), `moduleId`, `env`, `status` (`ProvisionStatus` enum),
  `config` Json, runtime handles (ecsServiceName, ecsTaskArn, endpointHost, mqttPort, mqttsPort,
  nlbTargetGroupArn, secretArn), `provisionProgress` Json, `lastSeenAt`, timestamps.
- Parallel layer: not linked to `Broker`/`Site` in this change.

### Decision 7 — Infra: add NLB (L4)
- `ingress-stack.ts`: NetworkLoadBalancer, TCP listeners 1883 + 8883, per-broker target groups
  created at provision time (or a shared listener with target-group-per-broker).
- Daemon SG: inbound 1883/8883 from the NLB.
- `bin/cdk.ts`: export `MQTT_NLB_ARN`, `MQTT_NLB_DNS`, listener ARNs as SSM params.
- ALB/Caddy untouched.

### Decision 8 — API surface (internal library + tRPC)
- Library core: `provisionBroker(moduleId, ctx, config)` etc. — callable by tRPC **and** a future
  node layer.
- tRPC `provisioning` router: `modules.list`, `broker.provision/start/stop/status/healthCheck/
  update/deprovision/list`.

## Risks / Trade-offs

- **NLB cost/complexity** → only per-broker target groups; ALB untouched; cost noted in tasks.
- **Kernel over-generalization (1 module today)** → keep contract minimal; only guarantee
  capability-neutral context; extend in follow-up modules.
- **Generalizing `Ec2ContainerProvisioner` could regress the daemon path** → keep existing
  signatures; add the reusable path as a new wrapper with its own tests.
- **EMQX REST secrets management** → reuse KMS + Secrets Manager (Decision 5/credentials).
- **Mosquitto has no REST API / Kafka `advertised.listeners` on dynamic ports** → out of scope here
  (stubs); documented for the follow-up changes.

## Migration Plan

- Additive only. New packages, new Prisma model (one migration), new tRPC router, new CDK NLB.
- No data migration; existing daemon/apply flow continues unchanged.
- Rollback: remove the `provisioning` router mount, drop the `ProvisionedBroker` table, revert the
  NLB stack additions. No impact on existing brokers/sites.

## Open Questions

- Should `provision` be synchronous (await RUNNING) or return immediately with background progress
  (like `provision-task.ts`'s 90s SLA)? Lean: background task + progress polling, mirroring the
  existing daemon provisioner.
- Per-broker NLB target group vs shared listener with SNI/port allocation — finalize during impl
  based on AWS quotas.
