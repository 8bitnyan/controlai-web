# Change: Auto-infer reusable device-types from incoming signals

## Why

When a board reports telemetry whose firmware `type` code is not yet registered in the device-type registry, the canvas falls back to **orphan** nodes (for unknown gateways) and **silently drops** unknown child sensors (`createNodesFromPayload` skips children whose `deviceTypeId` is `null`). The operator must then hand-build a matching device-type in `/admin/device-types/new` from scratch, re-deriving every field the signal already implies. This is slow, error-prone, and repeats for every new firmware code.

We want the same reusable device-type that the admin device-type builder produces — but **bootstrapped from the incoming signal**. The system infers a draft manifest (category, firmware ids, default signal, ports, visuals) from the payload, then hands it to the existing builder UI **pre-filled** so a system admin reviews and saves it through the unchanged `deviceType.create` path. Once saved, the type is registered, appears in the palette, and **future signals of the same firmware code auto-resolve** via `firmwareToDeviceTypeId()`.

## What Changes

- **New server inference (`device-type-registry`)**: a pure, well-tested function `inferDeviceTypeFromSignal(payload, target)` that maps an NBIRTH/DDATA payload (or one of its `info.devices[]` children) into a schema-valid draft `DeviceType` manifest. Smart inference of: `category` (gateway when children present, else sensor), `firmwareTypeIds` (normalized firmware code), `id`/`displayName`/`manufacturer`/`model` (slugged from the firmware code), `defaultSignal` (sensors only — format/units/range/rateMs heuristics), `ports` (gateway → rs485-bus in + mqtt-topic out mirroring `daejak-main-v1`; sensor → `[]`, relying on the implicit `_sensor_out` port), and `registrationHints.autoMatchSignature`.
- **New tRPC procedure `deviceType.inferFromSignal`** (systemAdminProcedure): accepts a candidate `hwid` + optional child id, loads the stored payload, computes a firmware **signature hash**, checks for an existing match, and returns either `{ alreadyExists: true, deviceTypeId }` or `{ alreadyExists: false, manifest, confidence }`.
- **Dedup column (Prisma migration)**: add `firmwareSigHash String? @unique` to `DeviceType`. Auto-created types persist this hash so the same firmware signal cannot spawn duplicate types (type-explosion guard). `deviceType.create` records the hash when present.
- **Claim-dialog UI (`device-lifecycle`)**: in the canvas node-detail / claim section, add a **"Create device-type from signal"** action (system-admin only) on candidates whose firmware code resolves to no registered type. Clicking it calls `inferFromSignal`; on `alreadyExists` it shows an "already exists" toast + migrate affordance; otherwise it redirects to `/admin/device-types/new` with the inferred manifest pre-filled.
- **Editor prefill (`device-type-registry`)**: `DeviceTypeEditor` reads an inferred manifest from a `prefill` source (URL search param) and hydrates the form, reusing every existing section, the live preview, validation, and the unchanged admin-gated Save.

## Impact

- Affected specs: `device-type-registry` (ADDED: signal inference, inferFromSignal procedure, firmware-signature dedup, editor prefill), `device-lifecycle` (ADDED: create-device-type-from-signal claim action)
- Affected code:
  - `packages/api/src/lib/` — NEW `infer-device-type.ts` (pure inference) + `firmware-signature.ts` (hash) ; reuses `payload-topology.ts`, `registration-matcher.ts`
  - `packages/api/src/routers/deviceType.ts` — NEW `inferFromSignal` procedure; `create` records `firmwareSigHash`
  - `packages/db/prisma/schema.prisma` — `DeviceType.firmwareSigHash` `@unique` + migration
  - `apps/web/components/canvas/nodes/node-detail-dialog.tsx` — new claim action button
  - `apps/web/components/admin/device-types/device-type-editor.tsx` + the `/admin/device-types/new` page — prefill hydration
  - `packages/shared-types/src/device-types/` — inference reuses `DeviceTypeSchema`, `defaultData`, the implicit `_sensor_out` port
- Non-goals: fully-automatic (no-click) creation; multi-sample range refinement; gateway/sensor categories beyond those two; consuming `autoMatchSignature` in the matcher (firmware-id match already suffices).
