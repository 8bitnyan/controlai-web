# IoT Auto-Device-Type Discovery: Platform Patterns, Best Practices & Pitfalls

**Date:** 2026-06-05  
**Context:** ControlAI — auto-creating device-type manifests from CBOR NBIRTH payloads when an unknown `firmwareTypeCode` is first seen.

---

## Summary

No major IoT platform **fully auto-creates** device types/profiles/templates from first-seen telemetry alone. The dominant pattern is **auto-provision the device instance** (not the type) into a `default` profile, then **flag for human assignment**. Azure IoT Central is the closest to our goal: it lets an operator press a button to "auto-generate template from raw data" — inferring capability shapes from telemetry — but requires human confirmation before the template enters service. ThingsBoard and AWS IoT require the profile/thing-type to **pre-exist**; unknown device telemetry lands in `default`. EdgeX and Hono register the device instance without type inference at all. Sparkplug NBIRTH (closest to our CBOR payload) is self-describing at the metric level but has no device-type abstraction — metrics are re-declared on every birth.

---

## Platform-by-Platform Findings

### 1. ThingsBoard — Device Profiles

| Aspect | Behavior |
|--------|----------|
| **Type auto-created?** | ❌ No. Profile must be pre-defined. |
| **First-seen device handling** | Device auto-created with `default` profile if unregistered telemetry arrives [MQTT GW API ref](https://thingsboard.io/docs/reference/gateway-mqtt-api/) |
| **Can pass type in payload?** | ✅ `v1/gateway/connect` can carry `"type": "profile-name"` [GitHub issue #8760](https://github.com/thingsboard/thingsboard/issues/8760) |
| **Race condition** | If telemetry arrives before connect with type, device lands in `default` profile — no way to fix after creation [Issue #14299](https://github.com/thingsboard/thingsboard/issues/14299) |
| **What gets inferred?** | Nothing. Telemetry keys are stored as-is (dynamic schema). |
| **Provisioning UX** | [Auto-provisioning](https://thingsboard.io/docs/pe/user-guide/provisioning/) — devices self-register with `provisionDeviceKey` + `provisionDeviceSecret` embedded in firmware. Profile is assigned by the provisioning config, not inferred. |

**Key takeaway:** ThingsBoard treats device type as an administrative concept that must exist before use. Devices are instances, not type-defining.

---

### 2. AWS IoT Core — Thing Types & Fleet Provisioning

| Aspect | Behavior |
|--------|----------|
| **Type auto-created?** | ❌ No. Thing types are pre-defined. |
| **First-seen device handling** | Three paths: (a) **JITP** — CA-signed cert triggers a provisioning template that creates thing, cert, policy atomically; (b) **JITR** — registers cert in `PENDING_ACTIVATION`, Lambda activates it; (c) **Fleet Provisioning** — device calls `RegisterThing` with claim cert + parameters [AWS docs](https://docs.aws.amazon.com/iot/latest/developerguide/iot-provision.html) |
| **Template model** | [Provisioning template](https://docs.aws.amazon.com/iot/latest/developerguide/provision-template.html) is a JSON doc with `Parameters` + `Resources` (Thing, Certificate, Policy). `ThingTypeName` is a config value or computed from template parameters. |
| **OverrideSettings** | `DO_NOTHING` / `REPLACE` / `MERGE` — controls idempotent re-provisioning |
| **Pre-provisioning hook** | Lambda can validate device payload before provisioning proceeds [CreateProvisioningTemplate API](https://docs.aws.amazon.com/iot/latest/apireference/API_CreateProvisioningTemplate.html) |
| **What gets inferred?** | Only what the template parameters capture. Device sends values; template decides which resource gets them. |

**Key takeaway:** AWS's model is "one template per device class." The template is authored offline, versioned, and carries the thing type + group membership. No runtime type inference.

---

### 3. Azure IoT Central — Device Templates (DTDL)

| Aspect | Behavior |
|--------|----------|
| **Type auto-created?** | ✅ **PARTIAL** — [UI-button-triggered auto-generation](https://learn.microsoft.com/en-us/azure/iot-central/core/howto-set-up-template) from raw telemetry. |
| **First-seen device handling** | Device announces `modelId` (DTMI like `dtmi:com:example:Thermostat;1`) on MQTT `CONNECT`. IoT Central looks in: (1) published templates, (2) [public DMR](https://devicemodels.azure.com), (3) → marks as **Unassigned** [MS Learn](https://learn.microsoft.com/en-us/azure/iot-central/core/concepts-device-templates) |
| **Auto-create template** | Operator selects "Auto-create template" from the raw data view. IoT Central infers capabilities from telemetry shape (key names, data types). **Preview feature** — only root-level telemetry/properties, no components. |
| **Two-stage lifecycle** | Draft mode → operator edits → **Publish** (live to devices). |
| **Model ID is fixed** | Device can only set model ID once, at first connection. Cannot be updated [IoT PnP conventions](https://learn.microsoft.com/en-us/azure/iot/concepts-convention) |
| **DPS integration** | DPS payload can carry `modelId` to select template at provision time [IoT PnP developer guide](https://learn.microsoft.com/en-us/azure/iot/howto-manage-digital-twin) |

**Key takeaway:** Closest to our design. Azure IoT Central has a **three-tier resolution** (published → public repo → mark unassigned) and a **human-in-loop "auto-create" button** that infers capabilities from raw telemetry. Templates are drafted, reviewed, then published.

---

### 4. EdgeX Foundry — Device Profiles & Provision Watchers

| Aspect | Behavior |
|--------|----------|
| **Type auto-created?** | ❌ No. Device profiles are pre-loaded from files or Core Metadata API. |
| **First-seen device handling** | [Provision Watchers](https://docs.edgexfoundry.org/3.1/microservices/device/details/DeviceDiscovery/) scan for devices using protocol properties + regex. Matching device → assigned to the specified `profileName`. |
| **Profile source** | Devices services push profiles to Core Metadata on first start. No runtime inference. |
| **Provision Watcher metadata** | Watcher specifies: `profileName`, `adminState`, optional `AutoEvents`. Matching uses `identifiers` (positive) and `blockingIdentifiers` (negative). |
| **Proposed extension** | Community [UCR document](https://docs.edgexfoundry.org/4.1/design/ucr/Provision-Watch-via-Device-Metadata/) proposes matching on `modelName`, `serialNumber`, `labels` — not protocol properties only. Still **no auto-creation** of profiles. |
| **Idempotency** | Device service checks Core Metadata before creating a device — dedup by protocol address. |

**Key takeaway:** EdgeX requires profiles to exist before any device can be discovered. The profile is pre-authored per device type. Discovery matches instances to types, never creates types.

---

### 5. Eclipse Hono — Auto-Provisioning (Device Instance Only)

| Aspect | Behavior |
|--------|----------|
| **Type auto-created?** | ❌ No type/profile concept in Hono's model. |
| **First-seen device handling** | [Auto-Provisioning](https://eclipse.dev/hono/docs/concepts/device-provisioning/) — device with X.509 cert from trusted CA connects → Device Registry creates: (1) unique device-id, (2) credentials, (3) registration info, (4) sends provisioning notification. |
| **Gateway-based provisioning** | Gateway with `auto-provisioning-enabled` authority can provision child edge devices on first telemetry-forwarding. |
| **What gets inferred?** | Nothing beyond certificate subject DN → device identity. No type, no capabilities. |
| **Idempotency** | `auto-provisioning-notification-sent` flag ensures at-least-once notification. Re-provisioning returns existing credentials. |
| **Template-based IDs** | `auto-provisioning-device-id-template` can generate IDs from cert attributes. |

**Key takeaway:** Hono handles device **instance** provisioning (creation + credential issuance), not **type** discovery. Our problem domain is above Hono's abstraction layer.

---

### 6. Eclipse Ditto — Digital Twin (Thing Must Pre-Exist)

| Aspect | Behavior |
|--------|----------|
| **Type auto-created?** | ❌ No. Things must be created via API before use. |
| **First-seen device handling** | [Connections](https://eclipse.dev/ditto/3.3/basic-connections.html) map inbound messages to Things. `enforcement` filters verify the device identity header matches the target `thing:id`. |
| **Auto-create Thing?** | Only through a custom external connector that calls the Ditto API. No built-in auto-creation. |
| **Policy model** | Things reference policies for access control. Common pattern: pre-create one policy per device class, reuse for all instances of that class [TTN demo](https://eclipse.dev/ditto/2020-04-16-connecting-to-ttn-via-mqtt.html). |

**Key takeaway:** Ditto requires "things" (digital twins) to exist before data flows. Type information is embedded in the thing's features/attributes schema, not inferred at ingestion.

---

### 7. Sparkplug NBIRTH (Directly Relevant — Our Payload Format)

| Aspect | Behavior |
|--------|----------|
| **Type auto-created?** | ❌ No formal type abstraction. The NBIRTH message is **self-describing**. |
| **What NBIRTH contains** | For each metric: name, alias, data type, current value, optional properties (units, min/max) [Sparkplug NBIRTH explained](https://iiotblog.com/2025/10/21/birth-certificates-for-machines-how-sparkplug-nbirth-messages-work/) |
| **How consumers use it** | MQTT consumers listen for NBIRTH on topic namespace, discover metrics dynamically. No registry or profile needed. |
| **Pitfalls** | Message size grows with metric count (256MB theoretical limit). Timestamps flattened to "now." Tag naming standardization required. |
| **Our CBOR NBIRTH** | Our `id`+`type` at top level + `info.devices[]` with per-child `id`+`type` is a **hybrid**: self-describing like Sparkplug, but with a type code that references a manifest. |

**Key takeaway:** Sparkplug's pure self-describing model works for real-time dashboards but is insufficient for our goal of a **reusable, versioned device-type manifest** with port topology, constraints, and registration hints.

---

## Auto-Discovery → Draft Template → Human Confirm: Best Practices

### The Three-Tier Resolution Cascade

Synthesized from Azure IoT Central + ThingsBoard + AWS IoT approaches:

```
  Tier 1: Exact Match — firmwareTypeCode found in registry
           → Auto-assign to existing manifest (no human needed)

  Tier 2: Signature Match — unknown firmwareTypeCode but
           autoMatchSignature (firmware hash / DICE attestation)
           matches a known manifest's registrationHints.autoMatchSignature
           → Propose match, show confidence, require human confirm

  Tier 3: Cold Unknown — no signature match, no firmware code
           → Auto-create provisional draft manifest from NBIRTH shape
           → Present to operator for review, edit, then publish
```

### What Metadata Can Be Inferred From First NBIRTH

| Payload Signal | What We Can Infer | Confidence |
|---------------|-------------------|------------|
| `payload.type` (firmware type code) | `firmwareTypeIds[0]`, proposed `id`, `displayName` | High (direct) |
| Gateway vs child role | `category` = `"gateway"` (for top-level), `"sensor"` (for children in `info.devices[]`) | High (structural) |
| Child type codes | `registrationHints.expectedChildTypeIds[]` — set of seen child firmware codes | Medium (first sample may be partial) |
| `payload.id` (12-byte UID) | Not stored in manifest (device-instance-level), but used for `autoMatchSignature` candidate | N/A |
| Number of ports | At minimum: 1 `mqtt-topic` port (all devices communicate via MQTT) | High |
| If children present | Gateway needs at least 1 `rs485-bus` or `mqtt-topic` port (per schema validation) | High |
| Metric names/types | `defaultSignal.format`, `defaultSignal.units`, `defaultSignal.range` from first reading | Medium (first value may not define range) |
| Reporting rate | `defaultSignal.rateMs` — from timestamp spacing or explicit field | Medium |
| Missing: manufacturer, model | ❌ Not inferable from NBIRTH alone → **human must supply** or derive from DICE attestation cert | None |

### Recommended UX Flow: "Smart Inference Auto-Create" (Button-Triggered)

Based on Azure IoT Central's auto-create + ThingsBoard's provisioning model:

1. **Detection** — Unknown `firmwareTypeCode` appears in CBOR NBIRTH → stored in `unknownTypes` list (existing [`MatchPlan.unknownTypes`](https://github.com/controlai-web/packages/api/src/lib/registration-matcher.ts#L51))
2. **Notification** — Badge or toast on device management UI: "3 devices with unknown type detected"
3. **Review list** — Operator sees a table:
   | Firmware Code | First Seen | Device Count | Suggested Action |
   |---|---|---|---|
   | `DAEJAK_X7` | 2 min ago | 1 | Auto-infer → |
   | `UNKNOWN_Z` | 1 hr ago | 12 | Auto-infer → |
4. **Click "Auto-infer"** → system creates a **draft** manifest:
   - `id` = auto-generated slug from firmware code
   - `displayName` = firmware code label
   - `manufacturer` = `"Unknown"` (placeholder, human must edit)
   - `model` = firmware code (placeholder)
   - `category` = `"sensor"` (if appears in `info.devices[]`) or `"gateway"` (if top-level)
   - `firmwareTypeIds` = `[firmwareTypeCode]`
   - `ports` = minimal: `[{ id: "mqtt", direction: "in", portType: "mqtt-topic", maxCount: 1, provides: [], accepts: [] }]`
   - `defaultSignal` = if telemetry sample available, infer format/units/range
   - `registrationHints.autoMatchSignature` = firmware version hash if available
   - `registrationHints.expectedChildTypeIds` = for gateways, unique child type codes seen
   - `visual` = default icon + color based on category
   - `datasheet` = empty draft
5. **Draft state** — Not usable by devices until **published** (Azure IoT Central pattern)
6. **Edit dialog** — Operator reviews/edits fields, especially manufacturer, model, ports
7. **Publish** — Draft becomes active; existing `unknownTypes` devices are re-matched; future devices match at Tier 1

---

## Pitfalls of Fully-Automatic Type Creation

### 1. Type Explosion (Cardinality Problem)

| Scenario | Risk |
|----------|------|
| Each firmware version treated as distinct type | Hundreds of nearly-identical manifests |
| Device firmware sends `type: "DAEJAK_VM_1.2.3"` (includes version) | Each firmware release creates a new manifest |
| Slight telemetry key differences between identical hardware | Manifests diverge for same device class |

**Guardrail:** Normalize firmware type codes — strip version suffixes before treating as a new type. Use `firmwareTypeIds` array to map multiple codes to one manifest (our existing design already supports this: see [`firmwareTypeIds` field](https://github.com/controlai-web/packages/shared-types/src/device-types/schema.ts#L45)).

### 2. Mis-Inference from First Payload

| Scenario | Risk |
|----------|------|
| First NBIRTH has 1 child → infer `expectedChildTypeIds: ["A"]` | Next NBIRTH reveals 5 types → draft was wrong |
| First telemetry value `temperature: 22.5` → infer `units: "celsius"` | Device actually sends in kelvin on next reading |
| Single sample defines `range: {min: 0, max: 100}` | Actual operational range is -20 to 85 |

**Guardrail:** Mark inferred fields (especially `defaultSignal.range`, `expectedChildTypeIds`) with **low confidence** — require human review. Collect N > 3 samples before proposing `range`.

### 3. Duplicate Manifests (Same Device Type, Different Drafts)

| Scenario | Risk |
|----------|------|
| Two gateway instances with same firmware code produce NBIRTH → each gets a separate draft | Two nearly-identical manifests for the same type |
| Operator approves both → confusion in registry | Support queries, broken connections |

**Guardrail:** Key draft manifests by a **canonical key** derived from `firmwareTypeCode + autoMatchSignature` (if present). Before creating a new draft, check for existing draft with same key. Suggest reusing/merging. AWS IoT uses `OverrideSettings` like `DO_NOTHING` / `MERGE` / `REPLACE` to handle the same pattern for thing attributes on re-provision.

### 4. Accidental Type Mutation

| Scenario | Risk |
|----------|------|
| Known device type has a firmware update that adds new telemetry keys | Auto-inference could mutate the shared manifest and break existing devices |
| New variant of a device sends slightly different payload | Same manifest gets conflicting edits |

**Guardrail:** Never auto-update an existing (published) manifest. Only create *new draft* manifests. The draft/confirm/publish gate prevents live mutation. Azure IoT Central enforces this with separate draft/publish states.

### 5. Idempotency Gaps

| Scenario | Risk |
|----------|------|
| Gateway sends NBIRTH twice → two auto-create flows race | Duplicate draft manifests or device registration failures |
| Reconnection with same firmware code after draft deletion | Re-triggers draft creation (desired, but must be idempotent) |

**Guardrail:** Use the combination of `firmwareTypeCode + gateway.idHex` as the dedup key for draft creation. Lock on this key. ThingsBoard uses `provisionState` server-side attribute, and Hono uses `auto-provisioning-notification-sent` flag for the same purpose.

---

## Mapping to Our Manifest Fields

| Manifest Field | Auto-Inference Strategy | Source | Requires Human? |
|---------------|----------------------|--------|-----------------|
| `id` | `slugify(firmwareTypeCode)` | NBIRTH `payload.type` / `child.type` | Maybe rename |
| `displayName` | `firmwareTypeCode` as display name | NBIRTH `type` field | ✅ Often rename |
| `manufacturer` | `"Unknown"` placeholder | ❌ Not in NBIRTH | ✅ **Required** |
| `model` | `firmwareTypeCode` placeholder | NBIRTH `type` field | ✅ **Required** |
| `category` | `"gateway"` for top-level, `"sensor"` for `info.devices[]` child | Structural inference from NBIRTH | Optional override |
| `firmwareTypeIds` | `[firmwareTypeCode]` | NBIRTH `type` field | Maybe add aliases |
| `ports` | Default `mqtt-topic` port; if children present, add `rs485-bus` | Structural + category inference | ✅ Often customize |
| `defaultSignal` | Infer `format` from telemetry shape, `rateMs` from timestamps, `range` from N>3 samples | Telemetry data | ✅ Review range/units |
| `registrationHints.autoMatchSignature` | From DICE attestation or firmware manifest hash | Device attestation payload | Optional |
| `registrationHints.expectedChildTypeIds` | Unique set of child `type` codes seen across NBIRTHs | NBIRTH `info.devices[].type` | ✅ Confirm representativity |
| `visual.iconRef` | Default by category (sensor → `"gauge"`, gateway → `"router"`) | Category inference | ✅ Pick real icon |
| `visual.accentColor` | Default by category | Category inference | ✅ Customize |
| `datasheet` | Empty `{}` | N/A | ✅ Fill in |

---

## Recommended Architecture: Idempotent Draft Pipeline

```
                   ┌─────────────────────┐
                   │  CBOR NBIRTH arrives │
                   └──────────┬──────────┘
                              │
                              ▼
                   ┌─────────────────────┐
                   │ Parse payloadTopology│
                   │ (existing code)      │
                   └──────────┬──────────┘
                              │
                    ┌─────────┴────────────┐
                    ▼                      ▼
            firmwareTypeCode          firmwareTypeCode
            registered                 UNKNOWN
                    │                      │
                    ▼                      ▼
            ┌──────────────┐    ┌──────────────────────────┐
            │ Tier 1:      │    │ autoMatchSignature check │
            │ Exact match  │    │ (firmware hash / DICE)   │
            │ → assign     │    └───────────┬──────────────┘
            └──────────────┘                │
                                   ┌───────┴────────┐
                                   ▼                ▼
                            signature match    no signature
                                   │                │
                                   ▼                ▼
                           ┌──────────────┐ ┌──────────────────────┐
                           │ Tier 2:      │ │ Tier 3:              │
                           │ Propose       │ │ Create draft manifest│
                           │ existing type │ │ from NBIRTH shape    │
                           └──────┬───────┘ └──────────┬───────────┘
                                  │                    │
                                  ▼                    ▼
                           ┌──────────────────────────────────┐
                           │  Draft state (not published)      │
                           │  Visible in "Pending Templates"   │
                           │  UI panel                         │
                           └────────────────┬─────────────────┘
                                            │
                                            ▼
                                   ┌────────────────┐
                                   │ Operator review │
                                   │ → edit → publish│
                                   └────────────────┘
                                            │
                                            ▼
                                   ┌────────────────┐
                                   │ Published → new │
                                   │ devices match   │
                                   │ at Tier 1       │
                                   └────────────────┘
```

### Dedup Key for Draft Creation

```
draftKey = `${normalize(firmwareTypeCode)}::${autoMatchSignature ?? 'no-sig'}`
```

Before inserting a draft, check if `draftKey` exists. If so, route to existing draft (increment device counter, don't duplicate).

---

## Key Citations

| Source | Link |
|--------|------|
| ThingsBoard — Gateway API auto-creates device with `default` profile when `type` omitted | [MQTT Gateway API Reference](https://thingsboard.io/docs/reference/gateway-mqtt-api/) |
| ThingsBoard — Race condition: telemetry before connect loses type | [GitHub Issue #14299](https://github.com/thingsboard/thingsboard/issues/14299) |
| ThingsBoard — Device Provisioning (auto + bulk) | [Provisioning Docs](https://thingsboard.io/docs/pe/user-guide/provisioning/) |
| AWS IoT — JITP / Fleet Provisioning with templates | [Device Provisioning Docs](https://docs.aws.amazon.com/iot/latest/developerguide/iot-provision.html) |
| AWS IoT — Provisioning Template (ThingTypeName, OverrideSettings) | [Provisioning Template Docs](https://docs.aws.amazon.com/iot/latest/developerguide/provision-template.html) |
| Azure IoT Central — Device Template auto-generation from unassigned device | [Autogenerate a device template](https://learn.microsoft.com/en-us/azure/iot-central/core/howto-set-up-template) |
| Azure IoT Central — Model discovery flow (published → DMR → unassigned) | [Concepts: Device Templates](https://learn.microsoft.com/en-us/azure/iot-central/core/concepts-device-templates) |
| Azure IoT PnP — Model ID announcement at connect time (one-shot, immutable) | [IoT PnP Conventions](https://learn.microsoft.com/en-us/azure/iot/concepts-convention) |
| EdgeX Foundry — Provision Watcher device discovery (regex on protocol properties) | [Device Discovery Docs](https://docs.edgexfoundry.org/3.1/microservices/device/details/DeviceDiscovery/) |
| EdgeX Foundry — Proposal to match on `modelName`, `serialNumber` etc. | [Provision Watch via Device Metadata UCR](https://docs.edgexfoundry.org/4.1/design/ucr/Provision-Watch-via-Device-Metadata/) |
| Eclipse Hono — Auto-provisioning creates device + credentials from X.509 | [Device Provisioning Concepts](https://eclipse.dev/hono/docs/concepts/device-provisioning/) |
| Eclipse Ditto — Connections with enforcement (device identity → twin matching) | [Basic Connections](https://eclipse.dev/ditto/3.3/basic-connections.html) |
| Sparkplug NBIRTH — Self-describing birth certificates for industrial IoT | [Sparkplug NBIRTH Blog](https://iiotblog.com/2025/10/21/birth-certificates-for-machines-how-sparkplug-nbirth-messages-work/) |
| NIST SP 1800-36 — Trusted IoT Device Network-Layer Onboarding | [NIST SP 1800-36](https://csrc.nist.gov/pubs/sp/1800/36/final) |
| NN/G — 5 Guidelines for User-Friendly Smart-Device Onboarding UX | [NN Group Article](https://www.nngroup.com/articles/smart-device-onboarding/) |
| Shifu Agent — AI-assisted auto-onboarding with reusable template output | [Edgenesis Blog](https://edgenesis.ai/news/introducing-shifu-agent) |

---

## Recommendations for ControlAI

1. **DO NOT auto-create published manifests.** Follow Azure IoT Central's draft/confirm/publish pattern.

2. **DO auto-create drafts** from NBIRTH shape, but mark all inferred fields as tentative. Use a clear "draft" badge and diff view in the UI.

3. **DO deduplicate drafts** using `normalize(firmwareTypeCode) + autoMatchSignature` as the canonical key. Mirror AWS IoT `OverrideSettings: { ... "DO_NOTHING" }` semantics for idempotency.

4. **DO infer `expectedChildTypeIds`** from the first NBIRTH, but add a note: "based on 1 sample — confirm when 5+ gateways of this type have reported."

5. **DO NOT infer `manufacturer` or `model`.** These must come from the operator or from DICE attestation certificates (future work).

6. **DO use `registrationHints.autoMatchSignature`** as the primary guardrail against type explosion — if two firmware versions share the same signature hash, they're the same type regardless of `firmwareTypeCode` label variance.

7. **DO NOT auto-update published manifests.** Changes must go through the draft workflow.

8. **DO collect N > 3 telemetry samples** before proposing `defaultSignal.range`. Use a "still learning" state until sufficient data is gathered.

9. **DO surface unknown types in the device management UI** with count + first-seen timestamp, so operators can batch-approve or batch-dismiss.

10. **DO consider a "gateway-level" auto-inference mode:** if a gateway's type is known and its `registrationHints.expectedChildTypeIds` is populated, children matching those codes can be auto-assigned with high confidence (Tier 1), even if the child type was previously unknown globally.
