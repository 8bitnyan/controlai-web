# Project Context

## Purpose

Multi-tenant web control plane for the controlai IoT provisioning daemon. The platform is migrating
toward an **n8n-style modular architecture**: everything that can be represented as a node becomes an
independent, API-driven **capability package** built on a shared provisioning kernel. See the North
Star strategy: `.slash/workspace/plans/north-star-modular-architecture.md`.

## Tech Stack

- TypeScript (ES2022), Node.js
- Frontend: Next.js 16 (App Router), React 19, Tailwind CSS, shadcn/ui
- API: tRPC v11, Zod
- Auth: better-auth v1.6+ (email+password, organization plugin)
- DB: Prisma ORM → Neon Postgres
- Monorepo: pnpm workspaces + Turborepo
- Infra: AWS CDK (ECS EC2, ALB+Caddy L7, NLB L4 for MQTT, Secrets Manager, KMS, CloudMap, Route53)
- Hosting: Vercel (web) + Neon (DB)

## Project Conventions

### Code Style

- Self-documenting code; no comments needed to understand intent. No `as any`, `@ts-ignore`,
  `@ts-expect-error`. Fix root causes, not symptoms.
- Prettier + ESLint enforced in CI (`pnpm format:check`, `pnpm lint`).
- Packages are scoped `@controlai-web/*`. Libraries build with `tsup`, test with `vitest`, type
  against `tsconfig.base.json`.

### Architecture Patterns

- **Modular capability packages.** Each node-representable capability (broker, storage, ingest,
  device, …) is its own package depending only on `@controlai-web/provisioning-kernel`.
- **Provisioning kernel contract.** Modules register with id `"<category>/<implementation>"`
  (e.g. `mqtt/emqx`) and implement the full lifecycle: `provision/start/stop/status/healthCheck/
  update/deprovision`. They receive a capability-neutral `ProjectContext`; capability-specific knobs
  live in a Zod-validated `config`.
- **Transport-agnostic cores.** Capability logic is plain TS callable by tRPC today and a future
  visual node layer tomorrow. tRPC routers are thin adapters.
- **Own your state.** Each capability persists in its own Prisma model(s), parallel to legacy tables
  until cutover.
- **Strangler-fig migration.** No big-bang rewrite. Build clean modular cores inside the repo and
  migrate one capability/screen/table at a time; the product stays shippable. DB changes are
  additive-first, destructive-last (add → dual-write/backfill → switch reads → deprecate → drop).

### Testing Strategy

- Vitest unit tests colocated per package; mock AWS SDK + external REST in provisioning modules.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` must be green. New tests are written by Coders, not by
  the Tester agent.
- Each migration phase must keep existing (legacy-path) tests passing until that path is explicitly
  retired.

### Git Workflow

- Conventional, scoped commits. Do not commit/push/PR unless explicitly requested.
- One OpenSpec change per migration slice; no change bundles more than one capability's destructive
  step.

## Domain Context

- **Daemon (legacy):** a controlai backend on ECS hosting multi-tenant tenants/sites; orchestrated
  by `packages/api` (`instance-provisioner.ts`, `apply.ts`) over HTTP. Being superseded gradually by
  capability modules (orchestrator cutover at Phase 5).
- **Hierarchy:** Organization → Project → Site (SiteGroup) → Broker → Device/Gateway.
- **Brokers:** MQTT (EMQX/Mosquitto) and Kafka; MQTT is raw TCP and requires an NLB (L4), not the
  L7 ALB/Caddy.
- **PKI/mTLS:** broker identity uses minted certs (cert/key/CA) stored encrypted (KMS + Secrets
  Manager); never persist partial identities.

## Important Constraints

- Existing daemon/apply flow must keep working until the orchestrator phase replaces it.
- ECS infra is parameterized via SSM (`/controlai/infra/*`); reuse it, don't fork it.
- MQTT TCP exposure needs NLB; the L7 ALB/Caddy ingress must remain untouched when NLB is added.
- Credentials/secrets always go through the existing KMS + Secrets Manager pattern.

## External Dependencies

- AWS: ECS, EC2, NLB/ALB, Secrets Manager, KMS, CloudMap, Route53, S3 (via `@aws-sdk/*` in
  `packages/api`).
- Neon Postgres (Prisma). Future storage connectors: AWS S3, Neon, Supabase.
- Broker images: EMQX 5.x, Eclipse Mosquitto, Kafka/Redpanda.
- Caddy (L7 reverse proxy admin API) for daemon HTTP routing.
