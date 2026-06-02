# controlai-web

Multi-tenant web control plane for the [controlai](https://github.com/8bitnyan/controlai) IoT provisioning daemon.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, Tailwind CSS, shadcn/ui |
| API | tRPC v11, Zod |
| Auth | better-auth v1.6+ (email+password, organization plugin) |
| Database | Prisma ORM → Neon Postgres |
| Monorepo | pnpm workspaces + Turborepo |
| Hosting | Vercel (web) + Neon (DB) |

The web app can also provision STM32-based gateway boards over USB-CDC directly from
desktop Chrome / Edge via the Web Serial API — see `apps/web/README.md`.

## Repo Layout

```
controlai-web/
├── apps/
│   └── web/              # Next.js 16 App Router application
├── packages/
│   ├── api/              # tRPC server + all routers
│   ├── db/               # Prisma client + schema + migrations
│   └── shared-types/     # Domain enums + Zod schemas shared across packages
├── .github/workflows/    # CI (lint, typecheck, unit, e2e)
├── turbo.json
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

## Getting Started

```bash
# Install dependencies
pnpm install

# Copy env file and fill in required values
cp apps/web/.env.example apps/web/.env.local

# Push DB schema
pnpm --filter @controlai-web/db prisma db push

# Seed dev data
pnpm --filter @controlai-web/db prisma db seed

# Start dev server
pnpm dev
```

## Environment Variables

See [`apps/web/.env.example`](apps/web/.env.example) for all required and optional env vars.

Notable vars for default daemon bootstrap:
- `DEFAULT_DAEMON_BASE_URL=https://default.daemons.controlai.io` — shared default-daemon HTTPS base URL (set per-environment).
- `DEFAULT_DAEMON_BEARER_TOKEN=` — bearer token for the shared default daemon (encrypted at rest in the DB; required for org bootstrap).
- `SYSTEM_ADMIN_EMAILS=` — comma-separated emails that are promoted to instance-wide `User.isSystemAdmin = true`.

## Device Type Builder

- Routes: `/admin/device-types`, `/admin/device-types/new`, `/admin/device-types/[id]/edit`
- Versioning: `major.minor`.
  - Breaking manifest changes require a **major** bump.
  - Non-breaking manifest changes use a **minor** bump.
- Breaking-change UX: edit flow shows a modal with detected breaking issues, requires a change note, and requires explicit **"I understand"** confirmation before save.
- Tag conventions:
  - Tags must be kebab-case (`^[a-z][a-z0-9-]*$`).
  - Connection compatibility is based on intersection of `source.provides ∩ target.accepts`.
  - Reserved pipeline tags: `mqtt-stream`, `metric-stream`, `rs485-uplink`.
  - Wildcard `*` is supported.

## Scripts

| Command | Description |
|---|---|
| `pnpm build` | Build all packages and apps via Turborepo |
| `pnpm dev` | Start all dev servers |
| `pnpm lint` | ESLint across monorepo |
| `pnpm typecheck` | TypeScript type-check across monorepo |
| `pnpm test` | Run Vitest unit tests |
| `pnpm format` | Auto-format with Prettier |
| `pnpm format:check` | Check formatting (used in CI) |

## Architecture

See [openspec/changes/add-controlai-web-skeleton/design.md](../openspec/changes/add-controlai-web-skeleton/design.md) for the architecture decision record.

## License

MIT — Copyright (c) 2026 8bitnyan
