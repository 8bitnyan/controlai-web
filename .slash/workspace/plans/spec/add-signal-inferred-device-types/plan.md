---
name: "Auto-infer reusable device-types from incoming signals"
overview: "Implement signal-driven device-type inference end to end: a Prisma firmwareSigHash dedup column + migration, pure firmware-signature and inference helpers (packages/api/src/lib), a system-admin inferFromSignal tRPC procedure that dedups by signature hash and returns either an existing type or a schema-valid draft manifest, create persisting the hash, device-type editor prefill hydration from a URL manifest, and a canvas claim-dialog 'Create device-type from signal' action gated to system admins on unknown firmware. Strict TDD where the spec names test files. The unchanged systemAdmin-gated deviceType.create remains the only Save path; firmwareSigHash rides on the manifest JSON (DeviceTypeSchema is .strict(), so the hash is stamped AFTER DeviceTypeSchema.parse())."
created: "2026-06-05T07:52:45Z"
last_updated: "2026-06-05T07:52:45Z"
isProject: false
type: "spec"
change_id: "add-signal-inferred-device-types"
plan_status: "done"
trigger: "slash apply add-signal-inferred-device-types — create an implementation plan for the OpenSpec change."
todos:
  - id: sig-migration
    content: "Add DeviceType.firmwareSigHash String? @unique to schema.prisma + nullable migration (no backfill)."
    status: done
  - id: sig-helpers
    content: "Add packages/api/src/lib/firmware-signature.ts: normalizeFirmwareCode + firmwareSignatureHash (sha256, 16 hex)."
    status: done
  - id: sig-tests
    content: "Unit tests for firmware-signature: normalization collapses _V1/-V2; hash stable + category-sensitive."
    status: done
  - id: infer-fn
    content: "Add packages/api/src/lib/infer-device-type.ts inferDeviceTypeFromSignal implementing the full design ruleset."
    status: done
  - id: infer-guard
    content: "Reject inputs with no firmware type code; run DeviceTypeSchema.parse() on the result before returning."
    status: done
  - id: infer-tests
    content: "Unit tests in infer-device-type.test.ts: sensor keyword units/range, gateway ports, fallbacks, missing-type throws, schema-valid."
    status: done
  - id: proc-infer
    content: "Add deviceType.inferFromSignal (systemAdminProcedure): load candidate payload, select gateway/child, compute hash, query by firmwareSigHash."
    status: done
  - id: proc-result
    content: "Return alreadyExists path or inferred draft with auto-<slug> id collision resolution (never shadow BUILTIN) + stamped firmwareSigHash + confidence."
    status: done
  - id: create-hash
    content: "Extend toDeviceTypeColumns/create to persist firmwareSigHash from the submitted manifest when present."
    status: done
  - id: proc-tests
    content: "Router tests: unknown firmware -> draft; duplicate hash -> unique-constraint fail; known firmware -> alreadyExists; non-admin -> unauthorized."
    status: done
  - id: editor-prefill
    content: "new/page.tsx reads ?prefill= (JSON), passes manifest as initialValue; editor honors prefill in new mode (iconRef->icon, accentColor->color)."
    status: done
  - id: editor-default
    content: "No prefill -> unchanged empty-form defaults; Save still posts via deviceType.create; firmwareSigHash survives the save spread."
    status: done
  - id: editor-tests
    content: "Editor test: prefill manifest populates sections + live preview; absent prefill renders defaults."
    status: done
  - id: claim-action
    content: "Claim-dialog 'Create device-type from signal' action, visible only to system admins on candidates whose firmware resolves to no registered type."
    status: done
  - id: claim-handler
    content: "On click call inferFromSignal: alreadyExists -> toast + use/migrate affordance; new -> router.push('/admin/device-types/new?prefill=...')."
    status: done
  - id: claim-tests
    content: "Component test: action visible only admin+unknown firmware; hidden otherwise; unknown navigates with prefill; known shows existing-type affordance."
    status: done
  - id: verify-suites
    content: "pnpm -F @controlai-web/api test, pnpm -F @controlai-web/web test, pnpm -F @controlai-web/db migration check all green."
    status: done
  - id: verify-typecheck
    content: "pnpm -w typecheck (turbo) across affected packages green."
    status: done
  - id: verify-smoke
    content: "Manual smoke: unknown-firmware signal -> claim action -> prefilled editor -> Save -> palette -> re-send resolves (no orphan/drop)."
    status: done
  - id: verify-openspec
    content: "openspec validate add-signal-inferred-device-types --strict passes."
    status: done
---

# Plan: Auto-infer reusable device-types from incoming signals

## Background & Research

### What this change does (from spec docs)
- `openspec/changes/add-signal-inferred-device-types/proposal.md` — gateway/child firmware codes that resolve to no registered device-type currently produce orphan nodes / silently-dropped children. This change bootstraps a schema-valid draft manifest from the signal, hands it to the existing builder UI pre-filled, and dedups by a firmware-signature hash.
- `design.md` — full inference ruleset table (lines 43–58), `auto-<slug>` id namespace (line 38–39), `firmwareSigHash = sha256(normalizedCode + ':' + category)` truncated to 16 hex (line 35), normalization collapses trailing `_V1`/`-V2` suffixes (line 36), confidence `high|medium|low` (line 60–61).
- `tasks.md` — 6 sections (1 signature+migration, 2 pure inference, 3 procedure, 4 editor prefill, 5 claim action, 6 verification).
- Delta specs: `specs/device-type-registry/spec.md` (inference fn, inferFromSignal, firmwareSigHash uniqueness, editor prefill) and `specs/device-lifecycle/spec.md` (claim action).

### Prisma model — `packages/db/prisma/schema.prisma`
`model DeviceType` (lines 404–422). Current columns: `id String @id @default(cuid())`, `source DeviceTypeSource`, `category DeviceTypeCategory`, `displayName`, `manufacturer`, `model`, `tags String[]`, `currentVersion`, `deletedAt`, `createdByUserId`, `createdAt`, `updatedAt`, `versions DeviceTypeVersion[]`, plus `@@index([tags], type: Gin)` and `@@index([category, deletedAt])`.
Add inside the model:
```prisma
  firmwareSigHash String? @unique
```
Enums: `DeviceTypeSource { BUILTIN ADMIN_EDITED CUSTOM }` (line 389), `DeviceTypeCategory { SENSOR GATEWAY BROKER INGEST TSDB MONITORING }` (line 395). NOTE: DB enum is UPPERCASE; the manifest `category` is lowercase (`sensor`/`gateway`). `toDeviceTypeColumns` uppercases it (see below).
`model DeviceTypeVersion` (lines 424+): composite PK `@@id([deviceTypeId, version])`, `manifest Json`.
Migration dir: `packages/db/prisma/migrations/` — naming pattern `YYYYMMDDHHMMSS_description` (e.g. `20260605021815_add_broker_mqtt_ca`). Create a new folder `…_add_devicetype_firmware_sig_hash/migration.sql` with `ALTER TABLE "DeviceType" ADD COLUMN "firmwareSigHash" TEXT;` + `CREATE UNIQUE INDEX "DeviceType_firmwareSigHash_key" ON "DeviceType"("firmwareSigHash");`. Generate via `pnpm -F @controlai-web/db db:migrate` (prisma migrate dev) — confirm SQL matches.

### DeviceType manifest schema — `packages/shared-types/src/device-types/schema.ts` (lines 1–123)
`export type DeviceType = z.infer<typeof DeviceTypeSchema>` (line 123). `DeviceTypeSchema` is `.strict().superRefine(...)`.
Field shapes the inference must satisfy:
```ts
Category = z.enum(['sensor','gateway','broker','ingest','tsdb','monitoring'])           // line 4
DevicePortSchema = z.object({                                                            // lines 7-28
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  labelI18n: z.record(z.string()).optional(),
  direction: z.enum(['in','out','bidir']),
  portType: PortType,                 // 'rs485-bus'|'mqtt-topic'|'analog-input'|'lorawan-uplink'|'ethernet'|'usb-serial'
  maxCount: z.number().int().positive(),
  provides: z.array(PortTagSchema).default([]),
  accepts: z.array(PortTagSchema).default([]),
  count: z.number().int().min(1).max(64).optional(),
  bundleSize: z.number().int().min(1).max(16).optional(),
})
DefaultSignalSchema = z.object({                                                         // lines 30-35
  rateMs: z.number().int().min(1),
  format: z.enum(['json','cbor','binary']),
  units: z.string(),
  range: z.object({ min: z.number(), max: z.number() }),
})
DeviceTypeSchema = z.object({                                                            // lines 37-121
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  displayName: z.string().min(1),
  displayNameI18n: z.record(z.string()).optional(),
  manufacturer: z.string().min(1),
  model: z.string().min(1),
  category: Category,
  firmwareTypeIds: z.array(z.string()).default([]),
  ports: z.array(DevicePortSchema).default([]),
  defaultSignal: DefaultSignalSchema.optional(),
  datasheet: z.object({ firmwareVersion?, datasheetUrl? (url), certifications: [] }).default({}),
  visual: z.object({ iconRef: z.string().min(1), accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/), badge?, componentRef? }),
  registrationHints: z.object({ autoMatchSignature?, expectedChildCount?, expectedChildTypeIds: [] }).default({}),
  constraints: z.object({ maxSimulatedRateMs?, minIntervalMs: z.number().int().min(1).default(100), maxPayloadBytes? }).default({}),
}).strict()
```
superRefine rules the inferred manifest MUST satisfy (lines 78–120):
- no duplicate port ids; `bundleSize <= count`;
- `defaultSignal.rateMs >= constraints.minIntervalMs`;
- **sensor REQUIRES `defaultSignal`** (lines 99–101);
- broker requires an mqtt-stream port + forbids defaultSignal;
- **gateway REQUIRES an `rs485-bus` OR `mqtt-topic` port** (lines 111–116);
- ingest/tsdb/monitoring forbid defaultSignal.
CRITICAL: because `.strict()`, an unknown extra key (`firmwareSigHash`, `source`, `tags`, etc.) on the object passed to `DeviceTypeSchema.parse()` THROWS. The inference function must parse the clean manifest, then the **caller** (procedure) stamps `firmwareSigHash` afterwards.

### Gateway ports template — `packages/shared-types/src/device-types/manifests/daejak/daejak-main-v1.ts` (lines 1–16)
```ts
registerDeviceType({
  id: 'daejak-main-v1', displayName: 'DAEJAK MAIN v1', manufacturer: 'DAEJAK', model: 'MAIN-V1',
  category: 'gateway', firmwareTypeIds: ['DAEJAK_MAIN_V1'],
  visual: { iconRef: 'router', accentColor: '#2563eb' },
  ports: [
    { id: 'rs485-1', direction: 'in',  portType: 'rs485-bus',  maxCount: 16, provides: [],              accepts: ['rs485-uplink'] },
    { id: 'mqtt-out', direction: 'out', portType: 'mqtt-topic', maxCount: 1,  provides: ['mqtt-stream'], accepts: [] },
  ],
  constraints: { minIntervalMs: 100 },
});
```
Inferred gateway ports MUST mirror this exactly (design line 52).

### Sensor template — `packages/shared-types/src/device-types/manifests/daejak/daejak-vm.ts` (lines 1–14)
```ts
registerDeviceType({
  id: 'daejak-vm', displayName: 'DAEJAK VM', manufacturer: 'DAEJAK', model: 'VM',
  category: 'sensor', firmwareTypeIds: ['DAEJAK_VM', 'MODULES_VM'],
  visual: { iconRef: 'gauge', accentColor: '#0ea5e9' },
  ports: [],   // zero ports — runtime injects _sensor_out
  defaultSignal: { rateMs: 1000, format: 'cbor', units: 'V', range: { min: 0, max: 24 } },
  constraints: { minIntervalMs: 100 },
});
```
Inferred sensor manifest declares `ports: []`. The implicit `_sensor_out` port (`provides: ['rs485-uplink']`) is injected at runtime by `injectImplicitPipelinePorts` in `packages/shared-types/src/device-types/runtime-registry.ts` (lines 7–23, sensor branch line ~19) — inference does NOT add it.

### Payload topology — `packages/api/src/lib/payload-topology.ts` (lines 1–126)
- `parsePayloadTopology(payload: unknown): PayloadTopology` (line 90) → `{ gateway: GatewaySpec; children: ChildSpec[] }`.
- Gateway top-level `id`/`type`; children enumerated from `payload.info.devices[]` with fallbacks `children[]`/`devices[]`/`modules[]` (lines 63–74) — each child has `id`/`type`.
- `idToHex()` (lines 39–61) handles Uint8Array / Buffer-JSON / number[] id shapes.
- Both gateway and children resolve `deviceTypeId` via imported `firmwareToDeviceTypeId()` (lines 101, 120) → `null` for unregistered codes.
- The inference input is "the gateway portion" OR "one named child" of a parsed topology; reuse `parsePayloadTopology` in the procedure to pick the right node, then feed its `{ type, children-presence, raw fields }` to `inferDeviceTypeFromSignal`.

### Firmware resolution — `packages/api/src/lib/registration-matcher.ts` (lines 1–54)
```ts
export function firmwareToDeviceTypeId(firmwareTypeCode: string): string | null {   // lines 11-19
  const candidates = listDeviceTypes({ category: 'sensor' })
    .filter((m) => m.firmwareTypeIds.includes(firmwareTypeCode))
    .map((m) => m.id).sort();
  if (candidates.length === 0) return null;
  if (candidates.length > 1) console.warn({ event: 'firmware-type-multiclaim', firmwareTypeCode, candidates });
  return candidates[0] ?? null;
}
```
GOTCHA: this only scans `category: 'sensor'` — gateways always return `null` here. For the claim-UI "resolves to no registered type" gate (task 5.1) DO NOT reuse this as-is for gateways, or a *known* gateway firmware (e.g. `DAEJAK_MAIN_V1`) would still show the action. See "Claim gating decision" below.

### Crypto — `packages/api/src/lib/crypto.ts` (lines 1–90)
No sha256 helper — only AES-GCM `encryptToken`/`decryptToken`. `firmware-signature.ts` must import Node's `crypto` directly: `import { createHash } from 'node:crypto'; createHash('sha256').update(input).digest('hex').slice(0, 16)`.

### deviceType router — `packages/api/src/routers/deviceType.ts` (lines 1–183)
- Imports: `TRPCError`, `Prisma` from `@controlai-web/db`, `z`, `{ router, protectedProcedure, systemAdminProcedure } from '../trpc'`, `diffManifest`, `emitDeviceTypeChanged`, `writeAudit`.
- `toDeviceTypeColumns(manifest)` (lines 24–34): returns `{ id: manifest?.id, category: UPPERCASE, displayName, manufacturer, model, tags }`. **Extend here** to add `firmwareSigHash: manifest?.firmwareSigHash ?? null` (task 3.3). Because `id: manifest?.id`, the inferred `auto-<slug>` becomes the DeviceType.id (overrides the cuid default — confirmed columns include `id`).
- `create` (lines 73–85): systemAdminProcedure, input `{ manifest: z.any(), changeNote? }`. Body: find actor org → `$transaction` { `tx.deviceType.create({ data: { ...toDeviceTypeColumns(input.manifest), source:'CUSTOM', currentVersion:'1.0', createdByUserId } })`; `tx.deviceTypeVersion.create({ data: { deviceTypeId, version:'1.0', manifest: input.manifest as Prisma.InputJsonValue, ... } })` } → `writeAudit` → `breakCache()` → `emitDeviceTypeChanged({...})`. NOTE: create does NOT call `DeviceTypeSchema.parse()`, so `firmwareSigHash` riding on the manifest JSON is stored harmlessly in the version row AND extracted to the column via the extended `toDeviceTypeColumns`.
- Add `inferFromSignal` as a new procedure in this `router({...})` object (tasks 3.1/3.2).

### incomingDevice router — `packages/api/src/routers/incomingDevice.ts` (lines 1–339)
- `listClaimCandidates` (lines 82–150, **orgProcedure**) returns `ClaimCandidate[]`: `{ hwid, source, firmwareTypeCode?, lastSeenAt, lastTopic?, hasPayload, payload?: unknown }`. `payload` is the raw `IncomingDevice.lastPayloadSnippet` (lines 116–117, 131); `firmwareTypeCode` = `snippet?.type` (line ~127).
- For `inferFromSignal` input `{ hwid, childIdHex? }`: load the candidate's payload (query `IncomingDevice` by hwid within the org, read `lastPayloadSnippet`) — mirror the snippet-loading already used by `listClaimCandidates`. Then `parsePayloadTopology(payload)` and pick gateway (no childIdHex) or the child whose hex id === childIdHex.

### Editor — `apps/web/components/admin/device-types/device-type-editor.tsx` (lines 1–228)
- Signature: `export function DeviceTypeEditor({ mode, initialValue }: { mode: 'new'|'edit'; initialValue: any; knownTags?: string[] })` (line 38).
- `DEFAULT_NEW_VALUE` (line 25): editor-internal shape using `visual: { icon: 'Cpu', color: '#6366f1' }` (NOT iconRef/accentColor), `source: 'CUSTOM'`, `configSchema: { fields: [] }`, etc.
- `normalizedInitial` (lines 40–44):
  ```ts
  if (mode === 'new') return DEFAULT_NEW_VALUE;            // <-- IGNORES initialValue in new mode
  const m = initialValue?.manifest ?? initialValue;
  return { ...m, visual: { icon: m?.visual?.icon ?? m?.visual?.iconRef ?? 'Cpu', color: m?.visual?.color ?? m?.visual?.accentColor ?? '#6366f1' }, displayNameI18n: {...} };
  ```
  TASK 4.1 must change the `mode === 'new'` branch so that when a non-empty prefill manifest is supplied (e.g. `initialValue?.id` truthy) it runs the same iconRef→icon / accentColor→color normalization instead of returning `DEFAULT_NEW_VALUE`. Keep returning `DEFAULT_NEW_VALUE` when no prefill (task 4.2). firmwareSigHash on the prefill manifest must survive into form values so Save persists it.
- `form = useForm({ defaultValues: normalizedInitial })` (line 47) — no zodResolver.
- `save` (lines 79–108): strips `source/tags/configSchema`, spreads `...rest`, remaps `visual:{ iconRef: value.visual.icon, accentColor: value.visual.color }`, cleans constraints (defaults minIntervalMs=100) and registrationHints, then `createMutation.mutateAsync({ manifest: payload })` for new mode (line ~103) and `router.push('/admin/device-types')`. firmwareSigHash is NOT in the strip list, so it survives in `...rest` → `payload.firmwareSigHash` → manifest JSON. Good.
- Mutations: `trpc.deviceType.create.useMutation()` (line 53). NodeLivePreview at line 214 (re-passes iconRef+icon both).

### New page — `apps/web/app/(app)/admin/device-types/new/page.tsx` (lines 1–19)
Server component. Currently: `const caller = await createServerCaller(); const allTags = await caller.deviceType.allKnownTags(); … <DeviceTypeEditor mode="new" initialValue={{}} knownTags={allTags} />`.
TASK 4.1: add `searchParams: Promise<{ prefill?: string }>` to props, await it, `const prefill = sp.prefill ? JSON.parse(decodeURIComponent(sp.prefill)) : {}` (wrap in try/catch → `{}` on parse error), pass `initialValue={prefill}`. (Next 15 passes searchParams as a Promise — mirror `[id]/edit/page.tsx` which awaits `params`.)

### Edit page (prefill mirror) — `apps/web/app/(app)/admin/device-types/[id]/edit/page.tsx` (lines 1–26)
Server component: awaits `params`, `caller.deviceType.get({ id })`, passes `initialValue` to `<DeviceTypeEditor mode="edit" initialValue={...} />`. The prefill flow mirrors this except the manifest comes from the URL, not the DB, and mode stays `new`.

### Claim dialog — `apps/web/components/canvas/nodes/node-detail-dialog.tsx` (lines 1–545)
- `import { toast } from 'sonner'` (line 13). Toast usage: `toast.success(...)`, `toast.error(title, { description })`.
- `ClaimSection` (lines 159–341), props `{ orgId, siteGroupId, deviceKey, nodePosition, onBindSuccess }`. Local `ClaimCandidate` type lines 129–137 (`firmwareTypeCode?`, `payload?`).
- Candidate rows rendered lines 236–301 — existing buttons: "노드 생성" (handleCreateFromPayload, gated on `c.hasPayload && c.payload`), "연결"/"USB 재프로비저닝". Add the new "Create device-type from signal" action button in this row block (task 5.1).
- trpc mutation pattern (lines 178–192): `trpc.incomingDevice.bindCandidateToNode.useMutation({ onSuccess, onError })` with `utils.*.invalidate(...)`. For inferFromSignal use `trpc.deviceType.inferFromSignal.useMutation()` (or `.useQuery` lazily) — since it returns data to branch on, a mutation called via `mutateAsync` then branch on `{ alreadyExists }` is cleanest.
- Navigation: this file uses shadcn `Dialog` (line 5), NOT next/router directly. Import `useRouter` from `next/navigation` for `router.push('/admin/device-types/new?prefill=' + encodeURIComponent(JSON.stringify(manifest)))` (task 5.2). The dialog stays open behind the redirect per design.

### System-admin gating patterns (apps/web)
- Server: `apps/web/app/(app)/layout.tsx` (lines 50–61) fetches `prisma.user.findUnique({ select: { isSystemAdmin: true } })` → passes `isSystemAdmin` into `AppShell`.
- AppShell props `isSystemAdmin?: boolean` (app-shell.tsx lines 43–119), conditional sidebar links.
- Client: `apps/web/app/(app)/orgs/[orgId]/settings/page.tsx` (lines 38–40): `const { data: orgs } = trpc.org.list.useQuery(); const isSystemAdminOrg = Boolean(orgs?.find(m => m.orgId === orgId)?.org.isSystemAdmin);`
- For the claim action (client component), use the `trpc.org.list` → `org.isSystemAdmin` client pattern (it's already a canvas/client context) to gate visibility.

### Claim gating decision (task 5.1 "resolves to no registered type")
`ClaimCandidate` does not currently carry a resolved deviceTypeId, and `firmwareToDeviceTypeId` only scans sensors. RECOMMENDED approach (keep server authoritative, avoid mis-gating known gateways): extend `incomingDevice.listClaimCandidates` to compute and return `resolvedDeviceTypeId: string | null` by checking the firmware code against **all** registered device-types (not just sensors) — e.g. a small helper that scans `listDeviceTypes()` across every category for `firmwareTypeIds.includes(code)`. The UI then gates the action on `isSystemAdmin && c.firmwareTypeCode && c.resolvedDeviceTypeId == null`. This touches incomingDevice.ts — assign it to the procedure slice (Batch 1) so the editor/claim UI (Batch 2/3) can consume the new field. (Alternative, if avoiding an incomingDevice.ts change: a dedicated `deviceType.resolvesFirmware` query — but the candidate-field approach is fewer round-trips and matches the existing candidate shape.)

### Test harnesses (all vitest)
- API lib tests: `packages/api/src/lib/__tests__/*.test.ts` — `import { describe, expect, it, beforeEach } from 'vitest'`. Registry setup uses `__resetRegistryForTests()` + `registerDeviceType({...})` (see payload-topology.test.ts lines 6–22 / registration-matcher.test.ts).
- Router tests: `packages/api/src/routers/__tests__/deviceType.test.ts` — `makeCaller(prisma, isSystemAdmin = true)` builds `appRouter.createCaller({ prisma, session:{ userId, email, isSystemAdmin }, userId, req })`; Prisma mocked with `vi.fn().mockResolvedValue(...)`; `$transaction: vi.fn(async (fn) => fn(prisma))`; `vi.mock('../../lib/audit-writer', ...)`. Add a new `__tests__/deviceType.inferFromSignal.test.ts` (or extend deviceType.test.ts) following this exact factory.
- Web component tests: `apps/web/components/admin/device-types/__tests__/device-type-editor.spec.tsx` — `@testing-library/react` + vitest; mock `next/navigation` (`useRouter: () => ({ push: vi.fn() })`), mock `@/lib/trpc/client` (each procedure → `{ useMutation: () => ({ mutateAsync: vi.fn() }) }` / `{ useQuery: () => ({ data: [] }) }`), mock `@xyflow/react` + device-node. Mirror for the claim-dialog test (add `incomingDevice.listClaimCandidates`, `deviceType.inferFromSignal`, `org.list` to the trpc mock).

### Verification commands
- `pnpm -F @controlai-web/api test`
- `pnpm -F @controlai-web/web test`
- `pnpm -F @controlai-web/db test` (migration/db suite) + confirm migration: `pnpm -F @controlai-web/db db:migrate` generated the expected SQL
- `pnpm -w typecheck` (root → `turbo run typecheck`)
- `openspec validate add-signal-inferred-device-types --strict`

## Testing Plan
(TDD: author/extend these test files BEFORE or alongside their implementation slices; the spec names each file explicitly.)
- [ ] `sig-tests`: Add `packages/api/src/lib/__tests__/firmware-signature.test.ts` — `normalizeFirmwareCode` uppercases/trims and strips trailing `_V1`/`-V2`/`_V12` so `DAEJAK_MAIN` and `DAEJAK_MAIN_V1` normalize identically; `firmwareSignatureHash(code, category)` is stable for same input, differs across categories, is 16 lowercase hex chars, and is suffix-insensitive (`DAEJAK_MAIN` == `DAEJAK_MAIN_V1` hash for same category).
- [ ] `infer-tests`: Add `packages/api/src/lib/__tests__/infer-device-type.test.ts` — (a) sensor child `DAEJAK_VM`-like → `category:'sensor'`, `ports:[]`, `defaultSignal.units:'V'`, range 0–24, `format:'cbor'`; (b) tilt keyword (`DAEJAK_TILT`) → units `deg`, range −180..180; (c) gateway payload with non-empty `info.devices[]` → `category:'gateway'`, gateway ports (`rs485-bus` in accepting `rs485-uplink` + `mqtt-topic` out providing `mqtt-stream`), NO `defaultSignal`; (d) unknown keywords → safe defaults `{ rateMs:1000, format:'json', units:'value', range:{min:0,max:100} }` and `manufacturer:'Unknown'` when no token; (e) missing `type` → throws; (f) EVERY emitted manifest passes `DeviceTypeSchema.parse()`; (g) id is `auto-<kebab(normalizedCode)>`.
- [ ] `proc-tests`: Add `packages/api/src/routers/__tests__/deviceType.inferFromSignal.test.ts` (or extend `deviceType.test.ts`) using `makeCaller` — unknown firmware (no hash match) → `{ alreadyExists:false, manifest, confidence }` with schema-valid manifest carrying `firmwareSigHash`; known firmware (mocked `findUnique` by `firmwareSigHash` hit) → `{ alreadyExists:true, deviceTypeId }`; non-admin caller → tRPC `UNAUTHORIZED`/`FORBIDDEN`; `create` with two manifests sharing the same `firmwareSigHash` → second rejects on the unique constraint (mock `tx.deviceType.create` to throw `Prisma` known unique error on the dup) and `toDeviceTypeColumns` includes `firmwareSigHash`.
- [ ] `editor-tests`: Extend `apps/web/components/admin/device-types/__tests__/device-type-editor.spec.tsx` — rendering `<DeviceTypeEditor mode="new" initialValue={inferredManifest}/>` populates identity/visual/defaultSignal sections from the manifest (iconRef→icon, accentColor→color) and the live preview reflects it; `<DeviceTypeEditor mode="new" initialValue={{}}/>` renders empty-form defaults unchanged.
- [ ] `claim-tests`: Add `apps/web/components/canvas/nodes/__tests__/node-detail-dialog.claim-action.spec.tsx` (mirror editor test harness mocks) — action visible only when `isSystemAdmin && firmwareTypeCode && resolvedDeviceTypeId == null`; hidden for known firmware or non-admin; clicking on unknown firmware (mock `inferFromSignal` → `{alreadyExists:false, manifest}`) calls `router.push` with a `prefill` query param; clicking when `{alreadyExists:true, deviceTypeId}` shows the existing-type toast/affordance and does NOT navigate to the editor.

## Implementation Plan

### Section 1 — Firmware signature + dedup column
- [ ] `sig-migration`: In `packages/db/prisma/schema.prisma` add `firmwareSigHash String? @unique` to `model DeviceType` (after `model`/`tags` block, before relations is fine). Run `pnpm -F @controlai-web/db db:migrate` to generate `packages/db/prisma/migrations/<ts>_add_devicetype_firmware_sig_hash/migration.sql` (nullable column + unique index, NO backfill). Re-run `pnpm -F @controlai-web/db build` (prisma generate) so the client types include the new field.
- [ ] `sig-helpers`: Add `packages/api/src/lib/firmware-signature.ts` exporting `normalizeFirmwareCode(code: string): string` (uppercase, trim, strip a single trailing version suffix matching `/[_-]V\d+$/`) and `firmwareSignatureHash(code: string, category: string): string` = `createHash('sha256').update(`${normalizeFirmwareCode(code)}:${category}`).digest('hex').slice(0,16)` (import `createHash` from `node:crypto`). Make `sig-tests` pass.

### Section 2 — Pure inference function
- [ ] `infer-fn`: Add `packages/api/src/lib/infer-device-type.ts` exporting `inferDeviceTypeFromSignal(input)` returning `{ manifest: DeviceType, confidence: 'high'|'medium'|'low' }`. Implement the full `design.md` ruleset: `category` (gateway when a non-empty children array exists via `info.devices[]`/`children[]`/`devices[]`/`modules[]`, else sensor); `firmwareTypeIds:[normalizedCode]`; `id = 'auto-' + kebab(normalizedCode)`; `displayName` title-cased; `manufacturer` first token (`'Unknown'` fallback); `model` remaining tokens (firmware code fallback); sensor `defaultSignal` via keyword→unit/range table (VM/volt→V 0–24; tilt/ang→deg −180..180; vib→g 0–16; default→value 0–100), `format` = `cbor` if payload was binary/cbor else `json`, `rateMs` explicit-field-or-1000 clamped ≥ minIntervalMs; gateway `ports` mirroring `daejak-main-v1` (rs485-bus in + mqtt-topic out), sensor `ports:[]`; `visual.iconRef` = `router`(gateway)/`gauge`(sensor), `accentColor` deterministic from firmware-code hash (valid `#rrggbb`); `registrationHints.autoMatchSignature = normalizedCode`; `constraints.minIntervalMs = 100`. Import `DeviceTypeSchema`/`DeviceType` from `@controlai-web/shared-types` and `normalizeFirmwareCode` from `./firmware-signature`.
- [ ] `infer-guard`: In `infer-device-type.ts`, throw a clear `Error` when no firmware `type` code is present (before building the manifest). After building the CLEAN manifest (no `firmwareSigHash`/extra keys), call `DeviceTypeSchema.parse(manifest)` and return the parsed value (assert-valid; a parse failure is a bug). Make `infer-tests` pass.

### Section 3 — inferFromSignal tRPC procedure
- [ ] `proc-infer`: In `packages/api/src/routers/deviceType.ts` add `inferFromSignal: systemAdminProcedure.input(z.object({ hwid: z.string(), childIdHex: z.string().optional() })).mutation(...)`. Load the candidate's stored payload (query `ctx.prisma.incomingDevice` by hwid within the actor org, read `lastPayloadSnippet`; reuse the snippet access pattern from `incomingDevice.listClaimCandidates`). `parsePayloadTopology(payload)`; pick the gateway when no `childIdHex`, else the child whose hex id equals `childIdHex`. Compute `firmwareSignatureHash(code, category)` and `findUnique({ where: { firmwareSigHash } })`.
- [ ] `proc-result`: On hash hit → return `{ alreadyExists: true, deviceTypeId: row.id }`. On miss → call `inferDeviceTypeFromSignal(selectedNode)`; resolve `auto-<slug>` id collisions against existing ids (`findUnique` / `findMany startsWith 'auto-'`), appending `-2`,`-3`… and NEVER reusing a `source:'BUILTIN'` id; stamp `manifest.firmwareSigHash = hash` AFTER inference's `DeviceTypeSchema.parse()`; return `{ alreadyExists: false, manifest, confidence }`. Also extend `incomingDevice.listClaimCandidates` to return `resolvedDeviceTypeId` (firmware resolution across ALL categories) per the Claim gating decision.
- [ ] `create-hash`: Extend `toDeviceTypeColumns` (deviceType.ts lines 24–34) to include `firmwareSigHash: manifest?.firmwareSigHash ?? null` so `create` persists the hash to the `DeviceType` row when present; manual/builtin manifests (no hash) stay `null`. No other create logic changes. Make `proc-tests` pass.

### Section 4 — Editor prefill
- [ ] `editor-prefill`: In `apps/web/app/(app)/admin/device-types/new/page.tsx` add `searchParams: Promise<{ prefill?: string }>`, await it, `JSON.parse(decodeURIComponent(prefill))` inside try/catch (→ `{}` on error), pass as `initialValue`. In `device-type-editor.tsx` `normalizedInitial` (lines 40–44), change the `mode === 'new'` branch: when `initialValue` is a non-empty manifest (e.g. `initialValue?.id`), normalize it (iconRef→icon, accentColor→color, displayNameI18n) like the edit branch instead of returning `DEFAULT_NEW_VALUE`; preserve `firmwareSigHash` onto the form values.
- [ ] `editor-default`: Ensure no-prefill (`initialValue` empty/`{}`) still returns `DEFAULT_NEW_VALUE` and the form behaves identically to today; verify Save still posts via `deviceType.create` and that `firmwareSigHash` (when prefilled) is NOT stripped in the `save` handler (it rides through `...rest` → `payload`). Make `editor-tests` pass.

### Section 5 — Claim-dialog action
- [ ] `claim-action`: In `apps/web/components/canvas/nodes/node-detail-dialog.tsx` add a "Create device-type from signal" button in the candidate row block (lines 236–301), visible only when `isSystemAdmin && c.firmwareTypeCode && c.resolvedDeviceTypeId == null`. Source `isSystemAdmin` via the `trpc.org.list` → `org.isSystemAdmin` client pattern. Add `resolvedDeviceTypeId?` to the local `ClaimCandidate` type (lines 129–137).
- [ ] `claim-handler`: Wire the button onClick to `trpc.deviceType.inferFromSignal.useMutation()` `mutateAsync({ hwid: c.hwid })` (+ `childIdHex` if the candidate is a child). On `{ alreadyExists: true, deviceTypeId }` → `toast` "already exists" with a use/migrate affordance (do not navigate). On `{ alreadyExists: false, manifest }` → `router.push('/admin/device-types/new?prefill=' + encodeURIComponent(JSON.stringify(manifest)))` (import `useRouter` from `next/navigation`); dialog stays open. Make `claim-tests` pass.

### Section 6 — Verification
- [ ] `verify-suites`: Run `pnpm -F @controlai-web/api test`, `pnpm -F @controlai-web/web test`, `pnpm -F @controlai-web/db test`; confirm the new migration applies cleanly (`pnpm -F @controlai-web/db db:migrate` / check generated SQL). All green.
- [ ] `verify-typecheck`: Run `pnpm -w typecheck` (root turbo) — fix any type errors across `@controlai-web/db`, `@controlai-web/api`, `@controlai-web/shared-types`, `@controlai-web/web`.
- [ ] `verify-smoke`: Manual: send an unknown-firmware signal → claim dialog shows "Create device-type from signal" → click → editor opens pre-filled → Save → new type appears in the palette → re-send the same firmware → it resolves to the new type (no orphan, child not dropped).
- [ ] `verify-openspec`: Run `openspec validate add-signal-inferred-device-types --strict` → passes.

## Delegation Notes

### Batch 1 (foundation — must land first)
- [ ] Coder A (DB): `sig-migration` → files: `packages/db/prisma/schema.prisma`, `packages/db/prisma/migrations/<ts>_add_devicetype_firmware_sig_hash/migration.sql`.
- [ ] Coder B (API pure libs, TDD): `sig-helpers` + `sig-tests` + `infer-fn` + `infer-guard` + `infer-tests` → files: `packages/api/src/lib/firmware-signature.ts`, `packages/api/src/lib/infer-device-type.ts`, `packages/api/src/lib/__tests__/firmware-signature.test.ts`, `packages/api/src/lib/__tests__/infer-device-type.test.ts`. (Independent of A; only depends on the existing shared-types schema.)

### Batch 2 (after Batch 1)
- [ ] Coder C (API procedure + router, TDD): `proc-infer` + `proc-result` + `create-hash` + `proc-tests` → files: `packages/api/src/routers/deviceType.ts`, `packages/api/src/routers/incomingDevice.ts` (add `resolvedDeviceTypeId`), `packages/api/src/routers/__tests__/deviceType.inferFromSignal.test.ts` (+ possible edit to `deviceType.test.ts`). Depends on B (imports inference + signature) and A (firmwareSigHash column in generated Prisma client).
- [ ] Coder D (Editor prefill, TDD): `editor-prefill` + `editor-default` + `editor-tests` → files: `apps/web/app/(app)/admin/device-types/new/page.tsx`, `apps/web/components/admin/device-types/device-type-editor.tsx`, `apps/web/components/admin/device-types/__tests__/device-type-editor.spec.tsx`. Independent surface — can run concurrently with Coder C (no shared files).

### Batch 3 (after Batch 2)
- [ ] Coder E (Claim action, TDD): `claim-action` + `claim-handler` + `claim-tests` → files: `apps/web/components/canvas/nodes/node-detail-dialog.tsx`, `apps/web/components/canvas/nodes/__tests__/node-detail-dialog.claim-action.spec.tsx`. Depends on C (consumes `deviceType.inferFromSignal` + `resolvedDeviceTypeId`) and D (redirects to the prefill editor route).

### Batch 4 (final, sequential)
- [ ] Coder F (Verification): `verify-suites` + `verify-typecheck` + `verify-smoke` + `verify-openspec`. Runs after all code merged.

### Dependencies
- `sig-migration` (A) must precede `create-hash`/`proc-*` (C): the Prisma client must expose `firmwareSigHash` before the procedure/columns reference it.
- `infer-fn`/`sig-helpers` (B) must precede `proc-*` (C): the procedure imports both.
- `proc-*` (C) must precede `claim-*` (E): the claim UI calls `inferFromSignal` and reads `resolvedDeviceTypeId`.
- `editor-prefill` (D) must precede `claim-handler` (E)'s smoke path (redirect target), but D and C are otherwise independent and run in parallel.

### Risk Areas
- **Strict schema vs firmwareSigHash**: `DeviceTypeSchema` is `.strict()` — stamp `firmwareSigHash` ONLY after `DeviceTypeSchema.parse()` (inference returns a clean manifest; the procedure adds the hash). The editor must not feed `firmwareSigHash` into any client-side `DeviceTypeSchema.parse()` (it doesn't today — no zodResolver).
- **`toDeviceTypeColumns.id = manifest.id`**: inferred `auto-<slug>` becomes the DeviceType primary key (overrides cuid). Collision resolution in `proc-result` is therefore load-bearing; never collide with a `source:'BUILTIN'` id.
- **Firmware resolution scope**: `firmwareToDeviceTypeId` scans only sensors; the claim gate must resolve across all categories (new `resolvedDeviceTypeId`) so known gateways don't falsely show the action.
- **Editor `mode==='new'` short-circuit**: today it discards `initialValue`; the prefill change must not regress the blank-new path (covered by `editor-default`/`editor-tests`).
- **Two coders never share a file**: incomingDevice.ts and deviceType.ts both belong to Coder C; node-detail-dialog.tsx is solely Coder E; device-type-editor.tsx solely Coder D.

## Done Criteria
- [ ] All `todos` in frontmatter are `status: done` and matching body checklists are `[x]`.
- [ ] `sig-tests`, `infer-tests`, `proc-tests`, `editor-tests`, `claim-tests` authored and green (TDD).
- [ ] `pnpm -F @controlai-web/api test`, `pnpm -F @controlai-web/web test`, `pnpm -F @controlai-web/db test` all green; migration applies cleanly.
- [ ] `pnpm -w typecheck` green across affected packages.
- [ ] `openspec validate add-signal-inferred-device-types --strict` passes.
- [ ] OpenSpec tasks 1.1–6.4 in `openspec/changes/add-signal-inferred-device-types/tasks.md` all satisfied (mark `- [x]` after implementation).
- [ ] Spec scenarios honored: inference (sensor/gateway/fallback/missing-type), inferFromSignal (unknown→draft, known→existing, non-admin→reject), firmwareSigHash uniqueness (dup prevented, manual/builtin null), editor prefill (populated vs default), claim action (admin+unknown only, redirect, existing-type affordance, future signals resolve).
