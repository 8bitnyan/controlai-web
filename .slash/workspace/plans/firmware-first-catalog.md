---
plan_status: approved
last_updated: 2026-06-07T11:29:00.719Z
---
# Firmware-First Device Catalog (manual node authoring)

## Goal

Stop guessing device types from incoming signals. Instead:
1. **Identify** each firmware signal against a **hand-curated, code-versioned catalog** of the 7 DAEJAK boards (exact `firmwareTypeIds` match).
2. When a signal has **no catalog match** → surface it as **unidentified** with a link to the manual builder, **prefilled with facts only** (firmware code, hwid, declared category, observed sample) — never with guessed units/range/ports.

```mermaid
flowchart LR
  fw["firmware signal<br/>type='DAEJAK_VM'"] --> mb[mqtt-bridge] --> inc[(IncomingDevice)]
  inc --> match{"firmwareToDeviceTypeId<br/>exact match vs catalog"}
  match -->|hit| ident["IDENTIFIED ✓<br/>(curated manifest)"]
  match -->|miss| draft["unidentified →<br/>facts-only prefill →<br/>human authors type"]
```

## Ground truth from firmware (`Babel-template-library`)

Every board hardcodes `FIRMWARE_NAME` and emits it as the CBOR `type` field. Fixed set of 7:

| `FIRMWARE_NAME`  | ver   | role     | primary signal (firmware struct)                    | rate    |
| ---------------- | ----- | -------- | --------------------------------------------------- | ------- |
| `DAEJAK_MAIN`    | 1.1.1 | gateway  | (orchestrator; rs485 master + mqtt uplink)          | 600 s   |
| `DAEJAK_SENSOR`  | 1.0.0 | sensor   | crack/reverseCrack/noise (mm,mm,dB), move/pulse     | 100 ms  |
| `DAEJAK_INCLINO` | 1.0.0 | sensor   | angX/Y/Z (deg), accX/Y/Z (g), temp (°C), water      | 500 ms  |
| `DAEJAK_VM`      | 1.0.0 | sensor   | angX/Y/Z (deg), accX/Y/Z (g), temp (°C), kine       | 500 ms  |
| `DAEJAK_MOTOR`   | 1.0.0 | actuator | motorState, pulse, position (mm) + inclino sub      | 1000 ms |
| `DAEJAK_CONTROL` | 1.0.0 | actuator | waterDetected, waterCount, tankStatus, LEDs, buzzer | 1000 ms |
| `DAEJAK_MUX`     | 1.0.1 | actuator | channels[24] {channel, value}                       | varies  |

All payloads are **CBOR**.

### Decisions baked into this plan
- **Category mapping:** all 6 RS485 slaves (incl. Motor/Control/MUX actuators) → category **`sensor`** so the existing `sensor → gateway` adjacency works unchanged. (`actuator` is not a category in the model; revisit later if needed.)
- **`defaultSignal` is one coarse descriptor** (rate/format/units/range) per board — units come from firmware (factual); **ranges below are sensible defaults you should confirm/edit** — they are not in firmware.
- **Two existing manifests are wrong and get corrected** (not just added):
  - `daejak-main-v1` matches `DAEJAK_MAIN_V1` but firmware emits `DAEJAK_MAIN` → real gateways never match today. Fix: add `DAEJAK_MAIN` to its `firmwareTypeIds` (keep id `daejak-main-v1` to avoid churn in ~10 tests).
  - `daejak-vm` has `units:'V', range 0..24` (wrong) → correct to vibration (`g`, 0..16).

## Proposed 7 manifests (you confirm ranges before seal)

| id (code)        | firmwareTypeIds                       | category | defaultSignal (rateMs, format, units, range)         | ports                          |
| ---------------- | ------------------------------------- | -------- | ---------------------------------------------------- | ------------------------------ |
| `daejak-main-v1`*| `DAEJAK_MAIN`, `DAEJAK_MAIN_V1`, `MODULES_MAIN` | gateway  | — (none)                                             | rs485-1 (in,×16), mqtt-out (out,×1) |
| `daejak-sensor`  | `DAEJAK_SENSOR`, `MODULES_SENSOR`     | sensor   | 100, cbor, `mm`, -50..50                             | [] (implicit `_sensor_out`)    |
| `daejak-inclino` | `DAEJAK_INCLINO`, `MODULES_INCLINO`   | sensor   | 500, cbor, `deg`, -180..180                          | []                             |
| `daejak-vm`*     | `DAEJAK_VM`, `MODULES_VM`             | sensor   | 500, cbor, `g`, 0..16                                | []                             |
| `daejak-motor`   | `DAEJAK_MOTOR`, `MODULES_MOTOR`       | sensor   | 1000, cbor, `mm`, 0..10000                           | []                             |
| `daejak-control` | `DAEJAK_CONTROL`, `MODULES_CONTROL`   | sensor   | 1000, cbor, `count`, 0..65535                        | []                             |
| `daejak-mux`     | `DAEJAK_MUX`, `MODULES_MUX`           | sensor   | 1000, cbor, `value`, 0..100                          | []                             |

`*` = corrected existing file. Visual icons: gateway=`router`, sensor=`gauge` (per-board accent colors picked from existing palette).

## Implementation slices

### Slice 1 — shared-types: curated catalog (Coder)
- Add 5 manifest files under `manifests/daejak/`: `daejak-sensor.ts`, `daejak-inclino.ts`, `daejak-motor.ts`, `daejak-control.ts`, `daejak-mux.ts` (mirror existing daejak file shape).
- Correct `daejak-main-v1.ts` (`firmwareTypeIds`) and `daejak-vm.ts` (`defaultSignal`).
- Register all 5 in `device-types/index.ts`.
- Update `__tests__/manifests/daejak.spec.ts` (add 5 rows, fix main's firmwareTypeIds) and ensure `aggregator.spec.ts` passes.

### Slice 2 — api + web: remove guessing, facts-only prefill (Coder)
- `packages/api/src/lib/infer-device-type.ts`: delete `KEYWORD_RULES`, `matchKeywords`, `scoreConfidence`, the guessed `defaultSignal`/units. Replace `inferDeviceTypeFromSignal` → `buildPrefillFromSignal(input)` returning **facts only**: `{ id (auto-slug), displayName, manufacturer, model, category, firmwareTypeIds:[code], visual, payload format }` and **no** `defaultSignal` for sensors (builder shows empty units/range for the human). Drop `confidence`.
- `packages/api/src/routers/deviceType.ts` `inferFromSignal`: keep dedup-by-`firmwareSigHash` + `alreadyExists`; return `{ alreadyExists:false, prefill, known, needsReview:!known }` (no confidence). Keep `firmwareToDeviceTypeId` identification untouched.
- `apps/web/components/devices/devices-client.tsx`: keep "카탈로그에 추가"; when result is **unidentified** (`!known`) make the affordance read clearly as "미식별 신호 — 수동 등록" and route to the fact-prefilled builder.
- `apps/web/components/canvas/nodes/node-detail-dialog.tsx` ClaimSection: same facts-only prefill path.
- Confirm `admin/device-types/new/page.tsx` + `device-type-editor.tsx` accept a **partial** prefill (missing `defaultSignal`) without crashing; add defaults in the form layer if needed (no schema bypass).
- Update tests: `infer-device-type.test.ts`, the `deviceType.inferFromSignal` test, `devices-client` test.

## Verification
- `packages/shared-types`: `vitest run` green (daejak + aggregator + validate-connection).
- `packages/api`: `vitest run` green (infer + inferFromSignal).
- `apps/web`: `vitest run` green (devices-client, node-detail-dialog); typecheck clean.
- Manual smoke: a real `DAEJAK_MAIN` / `DAEJAK_SENSOR` signal now resolves to its curated type; an unknown code shows "미식별 — 수동 등록".

## Out of scope
- No DB migration (catalog is code). No firmware changes. No `actuator` category. No change to mqtt-bridge ingest or claim/bind flow.