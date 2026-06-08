## 1. Firmware signature + dedup column

- [x] 1.1 Add `firmwareSigHash String? @unique` to the `DeviceType` model in `packages/db/prisma/schema.prisma` and create the migration (nullable, no backfill).
- [x] 1.2 Add `packages/api/src/lib/firmware-signature.ts`: `normalizeFirmwareCode(code)` (uppercase, trim, strip trailing version suffix like `_V1`/`-V2`) and `firmwareSignatureHash(code, category)` = `sha256(normalized + ':' + category)` truncated to 16 hex chars. Unit tests: normalization collapses `DAEJAK_MAIN`/`DAEJAK_MAIN_V1`; hash is stable + category-sensitive.

## 2. Pure inference function

- [x] 2.1 Add `packages/api/src/lib/infer-device-type.ts` exporting `inferDeviceTypeFromSignal(input)` that returns `{ manifest: DeviceType, confidence: 'high'|'medium'|'low' }`, implementing the ruleset in `design.md` (category, firmwareTypeIds, id `auto-<slug>` with collision suffix, displayName/manufacturer/model split, sensor `defaultSignal` unit/range keyword table, gateway ports mirroring `daejak-main-v1`, sensor `ports: []`, visual icon/color, registrationHints.autoMatchSignature).
- [x] 2.2 Reject inputs with no firmware `type` code. Run `DeviceTypeSchema.parse()` on the result before returning (assert valid).
- [x] 2.3 Unit tests in `packages/api/src/lib/__tests__/infer-device-type.test.ts`: sensor child (DAEJAK_VM-like → V/0–24, cbor), tilt keyword (deg/−180..180), gateway with `info.devices[]` → gateway ports + no defaultSignal, unknown keywords → safe defaults, missing `type` → throws, every emitted manifest passes `DeviceTypeSchema`.

## 3. inferFromSignal tRPC procedure

- [x] 3.1 Add `deviceType.inferFromSignal` (systemAdminProcedure) in `packages/api/src/routers/deviceType.ts`: input `{ hwid: string, childIdHex?: string }`; load the candidate payload (reuse `incomingDevice` candidate/payload access), select the gateway or the named child via `parsePayloadTopology`, compute signature hash, query `DeviceType` by `firmwareSigHash`.
- [x] 3.2 On hash hit → return `{ alreadyExists: true, deviceTypeId }`. On miss → call `inferDeviceTypeFromSignal`, apply `auto-<slug>` id collision resolution against existing ids (never shadow `source: 'BUILTIN'`), stamp `firmwareSigHash` onto the manifest, return `{ alreadyExists: false, manifest, confidence }`.
- [x] 3.3 Update `deviceType.create` to persist `firmwareSigHash` from the submitted manifest when present (write to the `DeviceType` row).
- [x] 3.4 Tests in `packages/api/src/routers/__tests__/`: unknown firmware → draft; second create with same hash → unique-constraint failure; known firmware → `{ alreadyExists: true }`; non-admin → unauthorized.

## 4. Editor prefill

- [x] 4.1 In the `/admin/device-types/new` page + `apps/web/components/admin/device-types/device-type-editor.tsx`, read a `prefill` source (URL search param: `encodeURIComponent(JSON.stringify(manifest))`), JSON-parse it, and feed it as `initialValue`/`defaultValues` (map manifest `visual.iconRef`/`accentColor` → editor `visual.icon`/`color`).
- [x] 4.2 No `prefill` → unchanged empty-form behavior. Save still posts through the existing `deviceType.create`.
- [x] 4.3 Test: editor renders populated sections from a prefill manifest; live preview reflects it; absent prefill renders defaults.

## 5. Claim-dialog action

- [x] 5.1 In `apps/web/components/canvas/nodes/node-detail-dialog.tsx`, add a "Create device-type from signal" action on candidates whose `firmwareTypeCode` resolves to no registered type, gated to system admins (reuse the existing admin/role check used elsewhere in the app).
- [x] 5.2 On click call `inferFromSignal`. `alreadyExists: true` → toast "already exists" + offer to use/migrate to `deviceTypeId`. `alreadyExists: false` → `router.push('/admin/device-types/new?prefill=' + encodeURIComponent(JSON.stringify(manifest)))`.
- [x] 5.3 Component test: action visible only for admin + unknown firmware; hidden for known firmware / non-admin; click on unknown navigates with a `prefill` param; click on known shows the existing-type affordance.

## 6. Verification

- [x] 6.1 `pnpm -F @controlai-web/api test`, `pnpm -F @controlai-web/web test`, and `pnpm -F @controlai-web/db` migration check all green.
- [x] 6.2 Typecheck across affected packages (`pnpm -w typecheck` or per-package).
- [x] 6.3 Manual smoke: send an unknown-firmware signal → claim dialog shows the action → redirect pre-fills the editor → Save → new type appears in the palette → re-sending the same firmware resolves to the new type (no orphan, child not dropped).
- [x] 6.4 `openspec validate add-signal-inferred-device-types --strict` passes.
