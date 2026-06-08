## Context

The device-type registry is the source of truth for what a canvas node *is*. A manifest (`DeviceTypeSchema`, `packages/shared-types/src/device-types/schema.ts`) carries `id`, `displayName`, `manufacturer`, `model`, `category`, `firmwareTypeIds[]`, `ports[]` (each with `provides`/`accepts` tags), `defaultSignal` (sensors only), `visual`, `registrationHints`, `constraints`. Manifests are created today only through the admin builder at `/admin/device-types/new`, which posts a sanitized manifest to the `systemAdminProcedure`-gated `deviceType.create`. That writes `DeviceType` + `DeviceTypeVersion` rows, emits `emitDeviceTypeChanged`, and the in-memory runtime registry is refreshed (`hydrateRegistryFromDb`) so the palette and `validateConnection` see the new type.

Incoming signals arrive as CBOR-decoded NBIRTH payloads stored on `IncomingDevice.lastPayloadSnippet` and surfaced to the claim UI via `incomingDevice.listClaimCandidates()` (`ClaimCandidate.payload`). `parsePayloadTopology(payload)` already splits a payload into a `gateway` (top-level `id`/`type`) and `children` (`info.devices[]` each with `id`/`type`), resolving each `deviceTypeId` via `firmwareToDeviceTypeId()` — which returns `null` for unregistered firmware codes. Those nulls are exactly the gap: unknown gateways become orphan nodes, unknown children are dropped.

A sibling bug fix in this codebase added an implicit `_sensor_out` upstream port (`provides: ['rs485-uplink']`) for zero-port sensors, so an inferred sensor manifest can declare `ports: []` and still connect to a gateway's `rs485-1` input.

## Goals / Non-Goals

- Goals:
  - Infer a **schema-valid** draft manifest from a single signal, for both gateway main-boards and sensor children.
  - Reuse the existing builder UI and the unchanged `deviceType.create` Save path (human confirm gate).
  - Prevent duplicate types for the same firmware code (idempotency).
  - Make future signals of a saved firmware code auto-resolve (already true once `firmwareTypeIds` contains the code).
- Non-Goals:
  - Fully automatic, no-click creation (rejected per research: type-explosion / mis-inference risk).
  - Draft/published lifecycle column (Save == Publish; the systemAdmin gate is sufficient guard).
  - Multi-sample statistical range refinement (single-sample heuristics + safe fallbacks only).
  - Wiring `registrationHints.autoMatchSignature` into the matcher (out of scope; `firmwareTypeIds` match already resolves future signals).
  - Inferring `manufacturer`/`model`/`datasheet`/`i18n` precisely — these are seeded with best-effort defaults for the human to correct.

## Decisions

### Decision: Trigger is a system-admin UI button, inference runs server-side
The "Create device-type from signal" action appears in the claim section only for `systemAdmin` users and only for candidates whose firmware code resolves to no registered type. It calls `deviceType.inferFromSignal` (systemAdminProcedure). Rationale: the final Save is already admin-gated, so exposing the button to non-admins would be a dead end; keeping inference server-side keeps the heuristic logic unit-testable and out of the bundle.
- Alternatives considered: client-side inference (harder to test, duplicates registry access); member-accessible inference (pointless without Save rights).

### Decision: Prefill the existing editor via redirect, not an inline modal
On a new (non-duplicate) result the client navigates to `/admin/device-types/new?prefill=<encoded manifest>`. `DeviceTypeEditor` reads the `prefill` search param, JSON-parses it, and uses it as `initialValue`/`defaultValues`. Reuses all 8 accordion sections, the live `NodeLivePreview`, validation, and the existing Save. The canvas stays open in its tab.
- Transport: `encodeURIComponent(JSON.stringify(manifest))` in the query string. The inferred manifest is small (well under URL limits). If a future payload makes this too large, fall back to a short-lived server-side draft keyed by id — not needed now.
- Alternatives considered: inline modal (a 20+-field editor inside a dialog is a known UX anti-pattern); sessionStorage handoff (works but query param is stateless, shareable, and back-button safe).

### Decision: Idempotency via `firmwareSigHash` unique column
Add `DeviceType.firmwareSigHash String? @unique`. The signature is `sha256(normalizedFirmwareCode + ':' + category)` truncated to 16 hex chars (`firmware-signature.ts`). `inferFromSignal` computes the hash and queries by it before inferring: a hit returns `{ alreadyExists: true, deviceTypeId }`. `deviceType.create` persists the hash from the manifest payload when present; the Postgres unique constraint makes dedup atomic even under races. Existing BUILTIN/manual types have `null` hash and are unaffected.
- Normalization: uppercase, trim, strip a trailing version suffix (`_V1`, `-V2`, etc.) so `DAEJAK_MAIN` and `DAEJAK_MAIN_V1` collapse to one signature. (Mirrors how `daejak-vm` already aliases `DAEJAK_VM`/`MODULES_VM`.)

### Decision: id namespace `auto-<slug>` with numeric collision fallback
Inferred `id` = `auto-` + kebab-slug of the normalized firmware code (e.g. `DAEJAK_TILT` → `auto-daejak-tilt`). If that id already exists (and is not the same firmware signature), append `-2`, `-3`, …. Never reuse or shadow a `source: 'BUILTIN'` id.

### Decision: Inference ruleset (single-sample heuristics + safe fallbacks)

| Manifest field | Inference rule | Fallback |
|---|---|---|
| `category` | `gateway` if payload/child has a non-empty children array (`info.devices[]`/`children[]`/`devices[]`/`modules[]`); else `sensor` | `sensor` |
| `firmwareTypeIds` | `[normalizedFirmwareCode]` (original code if normalization empties it) | `[]` is invalid → require a firmware code; reject inference if `type` absent |
| `id` | `auto-<kebab(normalizedCode)>` (+ collision suffix) | n/a |
| `displayName` | Title-cased words from the firmware code (`DAEJAK_TILT` → "Daejak Tilt") | the raw firmware code |
| `manufacturer` | First token of the firmware code (`DAEJAK`) | `"Unknown"` |
| `model` | Remaining tokens joined (`TILT V1`) | the firmware code |
| `defaultSignal` (sensor only) | `format`: `cbor` if payload was CBOR/binary else `json`; `units`/`range`: firmware-keyword table (e.g. VM/volt → V 0–24; tilt/ang → deg −180–180; vib → g 0–16; default → "value" 0–100); `rateMs`: explicit field if present else `1000` (clamped ≥ `minIntervalMs`) | `{ rateMs: 1000, format: 'json', units: 'value', range: { min: 0, max: 100 } }` |
| `ports` (gateway) | `[{ id:'rs485-1', direction:'in', portType:'rs485-bus', maxCount:16, provides:[], accepts:['rs485-uplink'] }, { id:'mqtt-out', direction:'out', portType:'mqtt-topic', maxCount:1, provides:['mqtt-stream'], accepts:[] }]` (mirrors `daejak-main-v1`) | same |
| `ports` (sensor) | `[]` — relies on implicit `_sensor_out` injected port | same |
| `visual` | `iconRef`: `router` for gateway, `gauge` for sensor; `accentColor`: deterministic from firmware-code hash | `{ iconRef:'cpu', accentColor:'#6366f1' }` |
| `registrationHints.autoMatchSignature` | normalized firmware code | omit |
| `constraints.minIntervalMs` | `100` | `100` |

Every inferred manifest MUST pass `DeviceTypeSchema.parse()` inside the inference function before being returned; a parse failure is a bug, not a runtime user error.

### Decision: confidence signal
`inferFromSignal` returns a coarse `confidence: 'high' | 'medium' | 'low'` (high when firmware code + signal fields are recognized; low when most fields fell back to defaults). The UI may surface it; it does not gate Save.

## Risks / Trade-offs

- **Mis-inference of units/range** → the human review step in the existing editor is the mitigation; values are clearly editable and the live preview shows them.
- **Type explosion from version-suffixed codes** → normalization collapses `_V1`/`_V2` suffixes into one signature; the `@unique` hash blocks re-creation.
- **URL length for prefill** → inferred manifests are small; documented server-draft fallback exists if ever needed.
- **`firmwareSigHash` backfill** → column is nullable; existing rows stay `null`, no backfill needed; only auto-created types populate it.

## Migration Plan

1. Add nullable `firmwareSigHash String? @unique` to `DeviceType`; `prisma migrate`. No data backfill (existing rows `null`).
2. Ship pure inference + hash helpers behind unit tests (no behavior change until wired).
3. Add `deviceType.inferFromSignal` procedure + record hash in `create`.
4. Add editor prefill hydration (backward compatible: no `prefill` param → current behavior).
5. Add the claim-dialog action last.
- Rollback: revert UI + procedure; the nullable column can remain harmlessly, or be dropped in a follow-up migration.

## Open Questions

- None blocking. Future: refine `defaultSignal.range` from N>3 DDATA samples; optional DRAFT lifecycle if auto-types ever need staging.
