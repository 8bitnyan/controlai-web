# Research: Signal Schema Inference from Telemetry Payload Samples

**Date:** 2026-06-05
**Context:** controlai-web — DeviceType manifest generation for IoT sensor/gateway boards (DAEJAK/ControlAI ecosystem)
**Scope:** Inferring structured device manifest fields from CBOR/JSON sensor payload samples

---

## Summary

This document defines a ruleset for inferring a `DeviceType` manifest from one (or few) telemetry payload samples. It covers four dimensions: (1) heuristics to infer field semantics (units, ranges, type classification, naming conventions), (2) structural differentiation of gateway/aggregator vs. leaf sensor payloads, (3) firmware type code normalization into displayName/manufacturer/model triples, and (4) safe default fallbacks with an inference-confidence marking scheme for human review.

---

## 1. Payload Shape Analysis

### 1.1 Gateway (Aggregator) vs. Leaf Sensor — Structural Differentiation

The key structural signal is whether the payload contains a **child-enumeration field** at top level or inside `info`:

| Structural Cue | Indicates | Source Evidence (codebase) |
|---|---|---|
| `payload.info.devices[]` exists as array | **Gateway** — this is the DAEJAK_MAIN canonical location for attached modules | [`payload-topology.ts:69`](https://github.com/controlai/controlai-web/blob/main/packages/api/src/lib/payload-topology.ts#L69) — `extractRawChildren` checks `payload.info.devices` first |
| `payload.children[]` exists as array | **Gateway** — fallback location | [`payload-topology.ts:70`](https://github.com/controlai/controlai-web/blob/main/packages/api/src/lib/payload-topology.ts#L70) |
| `payload.devices[]` or `payload.modules[]` exists as array | **Gateway** — secondary fallback | [`payload-topology.ts:71-72`](https://github.com/controlai/controlai-web/blob/main/packages/api/src/lib/payload-topology.ts#L71-L72) |
| `payload.type` is a short uppercase code (e.g. `"MAIN"`) and contains `id` as 12-byte binary | **Gateway** — NBIRTH/NDATA framing pattern | [`cbor-codec.ts:23-24`](https://github.com/controlai/controlai-web/blob/main/apps/simulator/src/cbor-codec.ts#L23-L24) |
| `payload.type` is a module code (e.g. `"DAEJAK_VM"`, `"MODULES_VM"`) with no children array | **Leaf Sensor** | [`registration-matcher.ts:12`](https://github.com/controlai/controlai-web/blob/main/packages/api/src/lib/registration-matcher.ts#L12) — `firmwareToDeviceTypeId` filters by `category: 'sensor'` |
| `payload.readings[]` contains sensorId+value pairs | **Gateway** — NDATA message; readings are piggybacked from children | [`inbound-normalizer.ts:111-129`](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/inbound-normalizer.ts#L111-L129) |
| Payload has flat scalar keys (no arrays, no nested objects) | **Leaf Sensor** — direct measurement readings | [inbound-normalizer.ts:130-131](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/inbound-normalizer.ts#L130-L131) — DDATA/DBIRTH paths extract from `info.*` flat keys |

**Decision rule:**

```
IF payload contains any of {info.devices[], children[], devices[], modules[]} → category = 'gateway'
ELSE IF payload.type is a known gateway firmware code (e.g. "MAIN", "DAEJAK_MAIN_V1") → category = 'gateway'
ELSE → category = 'sensor'
```

### 1.2 Gateway Implicit Pipeline Ports

Per [runtime-registry.ts:19](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/runtime-registry.ts#L19), sensors get an implicit upstream out-port automatically:

```typescript
sensor: [{ id: '_sensor_out', direction: 'out', portType: 'rs485-bus', maxCount: 1, provides: ['rs485-uplink'], accepts: [] }]
```

Gateways (when `ports: []`) do **not** receive implicit ports — they must declare explicit `rs485-bus` or `mqtt-topic` ports in their manifest. The inference engine should emit ports only when the sample topology confirms the device is an aggregator; otherwise emit `[]` and rely on `injectImplicitPipelinePorts`.

---

## 2. Field Semantic Inference Heuristics

### 2.1 Naming Convention → Semantic Mapping

The following table maps observed payload key patterns to inferred semantics. These are drawn from the existing manifests and sensor generators in the codebase:

| Key Pattern (regex) | Inferred Field Name | Inferred Units | Inferred Type | Source Examples |
|---|---|---|---|---|
| `^ang[XYZxyx]$` | `tilt-{axis}` | `deg` | `numeric` (float, ±180) | `angX`, `angY` — [tilt-generator.ts](https://github.com/controlai/controlai-web/blob/main/apps/simulator/src/generators/tilt-generator.ts) |
| `^acc[XYZxyz]$` | `acceleration-{axis}` | `g` | `numeric` (float) | Common MEMS accelerometer naming |
| `^gyro[XYZxyz]$` | `gyroscope-{axis}` | `deg/s` | `numeric` (float) | Common IMU naming |
| `^temp(?:erature)?$` | `temperature` | `C` | `numeric` (float) | `DEFAULT_TEMP` — [inbound-normalizer.ts](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/inbound-normalizer.ts) |
| `^hum(?:idity)?$` | `humidity` | `%` | `numeric` (float, 0-100) | Common sensor |
| `^press(?:ure)?$` | `pressure` | `kPa` | `numeric` (float) | Common sensor |
| `^vib(?:ration)?$` | `vibration` | `g` | `numeric` (float) | [vibration-generator.ts](https://github.com/controlai/controlai-web/blob/main/apps/simulator/src/generators/vibration-generator.ts) |
| `^noise(?:Level)?$` | `noise-level` | `dBA` | `numeric` (float, 30-130) | [generic-noise-meter.ts:11](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-noise-meter.ts#L11) |
| `^freq(?:uency)?$` | `frequency` | `Hz` | `numeric` (float) | [generic-vibrating-wire-sensor.ts:11](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-vibrating-wire-sensor.ts#L11) |
| `^volt(?:age)?$` | `voltage` | `V` | `numeric` (float) | [daejak-vm.ts:12](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/daejak/daejak-vm.ts#L12) |
| `^curr(?:ent)?$` | `current` | `A` | `numeric` (float) | Common sensor |
| `^state$` | `state` | `state` | `enum` (0/1) | [generic-control-485x2.ts:15](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-control-485x2.ts#L15) |
| `^[mb]at(?:tery)?$` | `battery` | `V` or `%` | `numeric` (float) | Common telemetry |
| `^rssi$` | `signal-strength` | `dBm` | `numeric` (int, -120 to 0) | Common RF telemetry |
| `^snr$` | `signal-to-noise` | `dB` | `numeric` (float) | Common RF telemetry |
| `^counter$` | `counter` | `count` | `numeric` (int ≥ 0) | Common telemetry |
| `^status$` | `status` | — | `string` or `enum` | Common telemetry |
| `^id$` | `device-id` | — | `binary` (12-byte hex) | [cbor-codec.ts:23](https://github.com/controlai/controlai-web/blob/main/apps/simulator/src/cbor-codec.ts#L23) |
| `^type$` | `firmware-type` | — | `string` | [cbor-codec.ts:24](https://github.com/controlai/controlai-web/blob/main/apps/simulator/src/cbor-codec.ts#L24) |
| `^version$` | `firmware-version` | — | `numeric` (int) | [cbor-codec.ts:25](https://github.com/controlai/controlai-web/blob/main/apps/simulator/src/cbor-codec.ts#L25) |

### 2.2 Numeric vs. Enum Discrimination

From a **single sample**, use these heuristics:

| Observation | Inference |
|---|---|
| Value is `0` or `1` and field name suggests state (state, status, flag, enabled) | **Likely enum/binary** — treat as `range: { min: 0, max: 1 }` with `units: 'state'` |
| Value is an integer with small magnitude (0-255) and field name suggests count/mode | **Likely enum** — mark `inferred.enum = true` |
| Value is a float with decimals | **Numeric measurement** — use float range |
| Value is a negative float | **Numeric** — range may span zero (e.g. `min: -180, max: 180` for tilt) |
| Value is very large (e.g. `> 10^9`) | **Likely timestamp** — propagate as `ts` field, not as a signal |
| Field name ends with `Ms` or contains `interval` | **Timing parameter** — not a signal field |

### 2.3 Range Inference from Single Sample

With only one sample, exact min/max cannot be determined. Use **firmware-type-specific constants** (from existing manifests):

| Firmware Type / Sensor Kind | Default Range | Source |
|---|---|---|
| Voltage sensor (DAEJAK_VM) | `{ min: 0, max: 24 }` | [daejak-vm.ts:12](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/daejak/daejak-vm.ts#L12) |
| Tilt/angle sensor (generic) | `{ min: -180, max: 180 }` | [generic-tilt-linear.ts:11](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-tilt-linear.ts#L11) |
| Temperature sensor (generic) | `{ min: 0, max: 100 }` | [generic-sensor.ts:11](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-sensor.ts#L11) |
| Vibration + tilt (standalone) | `{ min: 0, max: 180 }` | [generic-vibration-tilt-standalone.ts:11](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-vibration-tilt-standalone.ts#L11) |
| Vibrating wire sensor | `{ min: 10, max: 5000 }` | [generic-vibrating-wire-sensor.ts:11](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-vibrating-wire-sensor.ts#L11) |
| Generic sensor input | `{ min: 100, max: 1000 }` | [generic-sensor-input.ts:17](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-sensor-input.ts#L17) |
| Noise meter | `{ min: 30, max: 130 }` | [generic-noise-meter.ts:11](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-noise-meter.ts#L11) |
| Binary state (on/off) | `{ min: 0, max: 1 }` | [generic-control-485x2.ts:15](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-control-485x2.ts#L15) |
| Unknown/unclassified | `{ min: 0, max: 100 }` | Fallback — [generic-sensor.ts:11](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-sensor.ts#L11) |

**Implementation note:** When the firmware type code is recognized (e.g. `DAEJAK_VM`), use the known range from the registry as the inference seed. When unrecognized, apply suffix-based heuristics (e.g. `_VM` → voltage module → 0-24V range).

### 2.4 Format Detection (json / cbor / binary)

| Cue | Inferred Format |
|---|---|
| Payload decodes as valid CBOR (starts with CBOR major type byte) and contains `type: "MAIN"` or `readings[]` | `cbor` — this is the DAEJAK firmware protocol |
| Payload is valid JSON with `{ sensorId, value, ts }` shape | `json` — [manager.ts:544](https://github.com/controlai/controlai-web/blob/main/apps/simulator/src/manager.ts#L544) |
| Raw hex payload is small (< 32 bytes) with no JSON structure | `binary` — compact protocol |
| Content-Type header or MQTT topic indicates `application/cbor` or `+cbor` | `cbor` |
| No clear signal | `json` (safest default, most readable) |

### 2.5 Sample Rate (rateMs) Inference

The sample rate can sometimes be extracted from the payload itself:

| Source | Inference |
|---|---|
| `payload.settings.sensors[].intervalMs` exists | Use that value directly — [cbor-codec.ts:39](https://github.com/controlai/controlai-web/blob/main/apps/simulator/src/cbor-codec.ts#L39) |
| Timestamps across multiple samples (2+ received) | Compute `Δtimestamp` between consecutive samples |
| `payload.info.intervalMs` or `payload.intervalMs` exists | Use as `rateMs` |
| No timing info available | **Default: 1000ms** (1 Hz) — matches all existing manifests |
| User configurable per device | Clamp to `>= constraints.minIntervalMs` (default 100) — [schema.ts:91](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/schema.ts#L91) |

---

## 3. Firmware Type Code → DisplayName / Manufacturer / Model

### 3.1 Slugging / Normalization Conventions

The `firmwareTypeIds` array contains raw firmware type codes (e.g. `"DAEJAK_VM"`, `"MODULES_VM"`, `"DAEJAK_MAIN_V1"`). These must be mapped to the `{ displayName, manufacturer, model }` manifest triple.

**Rules (applied in order):**

1. **If a device type with this firmwareTypeId already exists in the registry**, reuse its displayName/manufacturer/model (from [code-registry.ts](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/code-registry.ts) or runtime).
2. **If the code matches a known pattern**, normalize as:
   - `SCREAMING_SNAKE_CASE` → split on `_`, title-case each segment
   - Uppercase first segment → `manufacturer`
   - Remaining segments → `model`
3. **Generate a stable manifest id** by lowercasing + hyphenating the firmware code: e.g. `DAEJAK_VM` → `daejak-vm`.

**Normalization table:**

| firmwareTypeId | displayName | manufacturer | model | Source |
|---|---|---|---|---|
| `DAEJAK_VM` | "DAEJAK VM" | "DAEJAK" | "VM" | [daejak-vm.ts:4-7](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/daejak/daejak-vm.ts#L4-L7) |
| `MODULES_VM` | "DAEJAK VM" | "DAEJAK" | "VM" | [daejak-vm.ts:9](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/daejak/daejak-vm.ts#L9) — same manifest, alternative firmware code |
| `DAEJAK_MAIN_V1` | "DAEJAK Main V1" | "DAEJAK" | "MAIN V1" | [daejak-main-v1.ts](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/daejak/daejak-main-v1.ts) |

**General algorithm:**

```typescript
function inferManifestMeta(firmwareTypeCode: string): {
  id: string;
  displayName: string;
  manufacturer: string;
  model: string;
} {
  const segments = firmwareTypeCode.split('_');
  const manufacturer = segments[0] || firmwareTypeCode;
  const model = segments.slice(1).join(' ') || firmwareTypeCode;
  const displayName = `${manufacturer} ${model}`;
  const id = firmwareTypeCode.toLowerCase().replace(/_/g, '-');
  return { id, displayName, manufacturer, model };
}
```

### 3.2 Multi-Code Resolution

A device may declare multiple `firmwareTypeIds` (e.g. `['DAEJAK_VM', 'MODULES_VM']`). This means the same physical board can report either code. The inference engine should:

1. Accept both codes as aliases for the same manifest.
2. When only one code is seen, pre-seed the other from known aliases.
3. Use the first code for the canonical `id` and `displayName` derivation.

### 3.3 Unrecognized Firmware Codes

When a firmware type code is not found in any registered manifest, the system currently returns `null` — [registration-matcher.ts:16](https://github.com/controlai/controlai-web/blob/main/packages/api/src/lib/registration-matcher.ts#L16). For inference:

- **Temporarily** generate an inferred manifest using the algorithm in §3.1.
- **Mark** the manifest as `inferred: true` so a human reviews it before promotion to the permanent registry.
- The `firmwareTypeIds` is set to `[code]` — the normalizer will find it on subsequent NBIRTHs.
- The `deviceTypeId` resolution in `firmwareToDeviceTypeId` now returns the inferred id instead of `null`.

---

## 4. Defaults & Inference Confidence Marking

### 4.1 Default Signal Fallback Table

When a manifest field cannot be confidently inferred from the payload, apply these fallbacks:

| Manifest Field | Fallback Value | Rationale |
|---|---|---|
| `defaultSignal.rateMs` | `1000` | Matches every existing manifest — see [schema.ts:91](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/schema.ts#L91) (validated against `constraints.minIntervalMs ≥ 100`) |
| `defaultSignal.format` | `"cbor"` | DAEJAK boards use CBOR; safer default than JSON for constrained devices |
| `defaultSignal.units` | `"value"` | Generic fallback — [generic-sensor.ts:11](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-sensor.ts#L11) |
| `defaultSignal.range.min` | `0` | Same as generic fallback range |
| `defaultSignal.range.max` | `100` | Same as generic fallback range |
| `visual.iconRef` | `"gauge"` | Generic sensor icon — [daejak-vm.ts:10](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/daejak/daejak-vm.ts#L10) |
| `visual.accentColor` | `"#10b981"` | Generic green — [generic-sensor.ts:9](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/manifests/core/generic-sensor.ts#L9) |
| `constraints.minIntervalMs` | `100` | Default in [schema.ts:71](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/schema.ts#L71) |
| `datasheet.certifications` | `[]` | Empty array default per [schema.ts:53](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/schema.ts#L53) |
| `registrationHints.expectedChildTypeIds` | `[]` | Empty array default per [schema.ts:66](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/schema.ts#L66) |

### 4.2 Inferrence Confidence Marking

Each inferred manifest field should carry metadata so downstream human reviewers can prioritize their verification.

**Proposed scheme** — add an optional `_inferred` suffix map to the manifest (or an `inferenceMeta` parallel object):

```typescript
type InferenceConfidence = 'confirmed' | 'high' | 'medium' | 'low' | 'fallback';

interface InferenceMeta {
  /** Per-field confidence assessment */
  fields: Record<string, InferenceConfidence>;
  /** Source payload that produced the inference (first decoded sample) */
  sourcePayloadId: string;
  /** Timestamp of inference */
  inferredAt: string;
  /** Number of samples analyzed */
  sampleCount: number;
  /** Human-readable rationale for each field */
  rationale: Record<string, string>;
}
```

**Confidence assignment rules:**

| Scenario | Confidence |
|---|---|
| Field value directly observed in payload (e.g. `rateMs` from `settings.sensors[].intervalMs`) | `high` |
| Field inferred from naming convention match (e.g. `angX` → units: `deg`) | `medium` |
| Field inferred from firmware-type known defaults (e.g. DAEJAK_VM → 0-24V) | `medium` |
| Field set to universal fallback (e.g. `rateMs: 1000`) | `low` |
| Firmware type unrecognized, displayName generated from slug | `low` |
| Category inferred from structural presence/absence of children array | `high` |
| Range guessed from single sample value ± heuristic buffer | `low` |
| Human-edited after inference | `confirmed` |

### 4.3 Inference Confidence → Visual Signal

The UI should surface inference confidence to operators:

- **Confirmed / High** — Green badge, no special treatment
- **Medium** — Yellow badge, "suggested" annotation
- **Low / Fallback** — Red badge, "needs review" annotation, disabled auto-activation

### 4.4 Preventing False Positives

Critical guards against over-inference:

1. **Never auto-register low-confidence manifests** — require human confirmation before writing to the runtime registry.
2. **Require ≥2 independent payload samples** before promoting `medium` to `high` (cross-validate values).
3. **Timestamp monotonicity check** — if multiple samples exist, verify the `ts` field increases monotonically; otherwise mark as `medium` regardless.
4. **RateMs sanity** — clamp inferred `rateMs` to `[100, 3600000]` (100ms to 1 hour). A single-sample inference cannot distinguish sub-100ms rates from jitter.
5. **Range expansion on multi-sample** — when 2+ samples exist, expand the range to `[min(observed), max(observed)]` plus 10% padding on each side (e.g. min = floor(min * 0.9), max = ceil(max * 1.1)).
6. **No destructive overwrite** — if a `confirmed` manifest already exists for a firmware type, the inference engine must detect the conflict and refuse to overwrite without explicit operator intent.

---

## 5. Complete Inference Ruleset Table

### Payload Field → Manifest Field Mapping

| Payload Observation | Manifest Path | Inference Rule | Confidence | Fallback |
|---|---|---|---|---|
| `payload.info.devices[]` exists | `category` | `"gateway"` | `high` | — |
| `payload.children[]` / `payload.devices[]` / `payload.modules[]` exists | `category` | `"gateway"` | `high` | — |
| No children array, `payload.type` is module code | `category` | `"sensor"` | `high` | — |
| `payload.readings[].sensorId` | `ports[].provides` | Gateway implicit: `rs485-uplink` (injected by runtime-registry) | `high` | — |
| `payload.type` string | `firmwareTypeIds[0]` | Direct copy | `high` | `[]` |
| `payload.settings.sensors[].intervalMs` | `defaultSignal.rateMs` | Use the value directly | `high` | `1000` |
| `payload.settings.sensors[].unit` | `defaultSignal.units` | Use the value directly | `high` | `"value"` |
| Multiple payload timestamps | `defaultSignal.rateMs` | Compute Δt between consecutive samples | `medium` | `1000` |
| `payload.settings.sensors[].min` | `defaultSignal.range.min` | Direct copy or expand with 10% padding | `high` if explicit, `low` if from single value |
| `payload.settings.sensors[].max` | `defaultSignal.range.max` | Direct copy or expand with 10% padding | `high` if explicit, `low` if from single value |
| Single observed value V | `defaultSignal.range` | Guess: `[0, V*2]` for positive, `[-|V|*2, |V|*2]` for signed | `low` | `{ min: 0, max: 100 }` |
| Format detection (CBOR header byte) | `defaultSignal.format` | `"cbor"` if CBOR major type, else `"json"` | `high` | `"cbor"` |
| `payload.id` is 12-byte binary | — | Record as `realUuid` on Device, not manifest | `high` | — |
| Firmware code `^[A-Z]+_[A-Z_0-9]+$` | `id`, `displayName`, `manufacturer`, `model` | Slug normalization per §3.1 | `low` (unrecognized), `medium` (known) | — |
| `displayName` derived from firmware code | `visual.iconRef` | `"gauge"` for sensors, `"router"` for gateways | `fallback` | `"gauge"` |
| `displayName` derived from firmware code | `visual.accentColor` | `"#10b981"` for sensors, `"#3b82f6"` for gateways | `fallback` | — |
| Category is `gateway` | `ports[]` | Add rs485-bus port per generic-gateway.ts pattern | `medium` | ports from generic-gateway |
| Category is `gateway` with `mqtt` keywords in name | `ports[]` | Add mqtt-topic ports per generic-main-gateway.ts | `medium` | ports from generic-main-gateway |
| Multiple firmware codes map to same brand (`DAEJAK_*`) | `firmwareTypeIds[]` | Group shared manifests by manufacturer | `medium` | — |

### Format References

The existing DeviceType manifest schema is defined at:
- [packages/shared-types/src/device-types/schema.ts](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/schema.ts) — Zod schema with superRefine cross-field validation
- [packages/shared-types/src/device-types/runtime-registry.ts](https://github.com/controlai/controlai-web/blob/main/packages/shared-types/src/device-types/runtime-registry.ts) — implicit port injection for sensors

---

## 6. Implementation Recommendations

### 6.1 Inference Pipeline Architecture

```
Raw CBOR/JSON Sample
        │
        ▼
[1. Decode + Identify] ─► firmware type code extraction
        │                      id (12-byte hex) extraction
        │                      format detection
        ▼
[2. Structural Classifier] ─► category (gateway / sensor)
        │                      children array extraction
        ▼
[3. Field Semantic Inferrer] ─► units, range, type per field
        │                          naming convention matcher
        ▼
[4. Manifest Builder] ─► displayName/manufacturer/model
        │                      firmwareTypeIds[]
        │                      defaultSignal
        │                      visual defaults
        ▼
[5. Confidence Scorer] ─► inferenceMeta per field
        │
        ▼
[6. Registry Matcher] ─► firmwareToDeviceTypeId() lookup
                            conflict detection
                            human review gate
```

### 6.2 Key Files to Modify or Reference

| File | Role in Inference |
|---|---|
| `packages/api/src/lib/payload-topology.ts` | Gateway/child extraction — reference for structural classification |
| `packages/api/src/lib/registration-matcher.ts` | `firmwareToDeviceTypeId` — the resolution target for inferred manifests |
| `packages/shared-types/src/device-types/schema.ts` | DeviceType schema definition — output format for inference |
| `packages/shared-types/src/device-types/runtime-registry.ts` | `injectImplicitPipelinePorts` — post-inference processing |
| `packages/shared-types/src/device-types/code-registry.ts` | Existing code-registered manifests — source of known firmwareTypeIds |
| `packages/shared-types/src/inbound-normalizer.ts` | Payload decoding + children/readings extraction patterns |
| `packages/shared-types/src/device-types/categories.ts` | `isSensorlikeDeviceType` — classification helper |
| `apps/simulator/src/cbor-codec.ts` | Payload structure (NBIRTH/NDATA) — canonical shape to match |
| `apps/simulator/src/generators/*.ts` | Sensor value generation — semantic range hints |

### 6.3 Rejection of Non-Inferrable Fields

The following manifest fields **cannot** be inferred from payload samples and must always be configured manually or via defaults:

| Manifest Field | Why Not Inferrable | Default |
|---|---|---|
| `datasheet.datasheetUrl` | External documentation link | `undefined` |
| `datasheet.firmwareVersion` | Requires knowledge of release history | `undefined` |
| `visual.badge` | Stylistic choice | `undefined` |
| `visual.componentRef` | UI component binding | `undefined` |
| `registrationHints.expectedChildCount` | Deployment-specific topology | `undefined` |
| `registrationHints.autoMatchSignature` | Internal routing hint | `undefined` |
| `constraints.maxPayloadBytes` | Requires measurement across message types | `undefined` |
| `ports[].labelI18n` | Internationalization strings | `undefined` |
| `displayNameI18n` | Internationalization strings | `undefined` |

---

## 7. Edge Cases

### 7.1 Mixed Payloads (Gateway reporting as Sensor)

If a payload has `info.devices[]` but also has direct sensor readings at top level, classify as **gateway** and create inferred child manifests for each device entry with the observed sensor config.

### 7.2 Empty Children Arrays

`info.devices: []` (empty array) still signals gateway category — the board has the capacity to aggregate but has no children attached. Create manifests for both the gateway and a placeholder "generic sensor" child type.

### 7.3 Firmware Code Conflicts

If two different `firmwareTypeId` values map to the same normalized `id` (e.g. `MODULES_VM` and `MODULES_V2` both → `modules-vm`), append a numerical suffix: `modules-vm-2`.

### 7.4 CBOR-Only Boards with No JSON Equivalent

Many DAEJAK boards only emit CBOR (never JSON). The inference engine should detect CBOR by attempting to decode the raw buffer. If CBOR decode succeeds and the result has `type: "MAIN"`, set `format: "cbor"` and `category: "gateway"`. If CBOR fails but JSON parse succeeds, try JSON path. If both fail, fall back to `binary` format.

---

## References

1. **RFC 8949: CBOR** — [https://www.rfc-editor.org/rfc/rfc8949.html](https://www.rfc-editor.org/rfc/rfc8949.html)
2. **RFC 8610: CDDL** — [https://www.rfc-editor.org/rfc/rfc8610.html](https://www.rfc-editor.org/rfc/rfc8610.html)
3. **cddl-rs (Rust)** — [GitHub: anweiss/cddl](https://github.com/anweiss/cddl) — CDDL parser/validator with JSON + CBOR support
4. **google/cddlconv** — [GitHub](https://github.com/google/cddlconv) — CDDL → TypeScript/Zod schema conversion
5. **Azure IoT Hub Device Twins** — [Microsoft Learn](https://learn.microsoft.com/en-us/azure/iot-hub/iot-hub-devguide-device-twins) — Device twin JSON structure as a reference pattern
6. **DTDL v3** — [Azure Digital Twins Definition Language](https://azure.github.io/opendigitaltwins-dtdl/DTDL/v3/DTDL.v3.html) — Industry standard for digital twin model definitions
7. **PSON: Serialization Format for IoT** — [PMC8271575](https://pmc.ncbi.nlm.nih.gov/articles/PMC8271575) — Academic reference on compact IoT serialization
8. **MQTT Topic Design Best Practices (ISA-95/UNS)** — [dev.to](https://dev.to/zakiullah_barakzai_bcb8ee/mqtt-topic-and-message-payload-design-best-practices-isa-95-and-uns-principles-for-industrial-c6l)
