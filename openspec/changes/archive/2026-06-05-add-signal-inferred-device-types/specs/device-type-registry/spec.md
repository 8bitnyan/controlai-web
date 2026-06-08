## ADDED Requirements

### Requirement: Device-type inference from an incoming signal

The system SHALL provide a pure function that maps an incoming device signal — either a top-level gateway payload or one of its `info.devices[]` children — into a schema-valid draft `DeviceType` manifest, inferring `category`, `firmwareTypeIds`, `id`, `displayName`, `manufacturer`, `model`, `ports`, `defaultSignal` (sensors only), `visual`, and `registrationHints.autoMatchSignature` using single-sample heuristics with deterministic fallbacks. The returned manifest MUST satisfy `DeviceTypeSchema`.

#### Scenario: Sensor child with known signal keywords

- **WHEN** inference runs on a child entry whose firmware `type` is `DAEJAK_TILT` and whose payload carries no nested children
- **THEN** the manifest SHALL have `category: 'sensor'`, `firmwareTypeIds` containing the normalized firmware code, `ports: []`, and a `defaultSignal` whose `units`/`range` reflect the tilt keyword (degrees, −180..180) and whose `format` matches the wire format
- **AND** the manifest SHALL pass `DeviceTypeSchema` validation

#### Scenario: Gateway main-board with children

- **WHEN** inference runs on a payload whose firmware `type` is an unknown main-board code and whose `info.devices[]` is non-empty
- **THEN** the manifest SHALL have `category: 'gateway'`, no `defaultSignal`, and `ports` containing an `rs485-bus` input accepting `rs485-uplink` plus an `mqtt-topic` output providing `mqtt-stream`

#### Scenario: Unrecognized fields fall back to safe defaults

- **WHEN** inference runs on a sensor signal whose keywords match no unit/range rule
- **THEN** `defaultSignal` SHALL default to `{ rateMs: 1000, format: 'json', units: 'value', range: { min: 0, max: 100 } }` and `manufacturer` SHALL default to `"Unknown"` when no manufacturer token can be derived

#### Scenario: Missing firmware code is rejected

- **WHEN** inference runs on a payload that carries no `type` firmware code
- **THEN** inference SHALL fail with a clear error rather than emit a manifest with empty `firmwareTypeIds`

### Requirement: Infer-from-signal procedure with firmware-signature dedup

The system SHALL expose a system-admin-gated `deviceType.inferFromSignal` procedure that loads a discovered candidate's stored payload, computes a normalized firmware signature hash, and either returns an existing matching device-type or an inferred draft manifest with a confidence indicator.

#### Scenario: Unknown firmware returns an inferred draft

- **WHEN** a system admin invokes `inferFromSignal` for a candidate whose firmware signature hash matches no existing `DeviceType`
- **THEN** the procedure SHALL return `{ alreadyExists: false, manifest, confidence }` where `manifest` is a schema-valid draft and `confidence` is one of `high | medium | low`

#### Scenario: Already-registered firmware returns the existing type

- **WHEN** a system admin invokes `inferFromSignal` for a candidate whose firmware signature hash matches an existing `DeviceType`
- **THEN** the procedure SHALL return `{ alreadyExists: true, deviceTypeId }` and SHALL NOT fabricate a new manifest

#### Scenario: Non-admin is rejected

- **WHEN** a user without the system-admin role invokes `inferFromSignal`
- **THEN** the procedure SHALL reject with an authorization error

### Requirement: Firmware signature uniqueness on device-types

The `DeviceType` model SHALL carry an optional unique `firmwareSigHash`, and `deviceType.create` SHALL persist it when the submitted manifest is signal-derived, so the same firmware signal cannot create duplicate device-types.

#### Scenario: Duplicate signature is prevented atomically

- **WHEN** two create requests carrying the same `firmwareSigHash` are submitted
- **THEN** at most one SHALL succeed and the second SHALL fail on the unique constraint

#### Scenario: Manual and built-in types are unaffected

- **WHEN** a device-type is created through the manual admin editor without a firmware signature
- **THEN** its `firmwareSigHash` SHALL be `null` and SHALL NOT collide with any other null-signature type

### Requirement: Device-type editor prefill from an inferred manifest

The device-type editor SHALL hydrate its form from a provided inferred manifest so an admin reviews and saves a signal-derived draft through the unchanged create path, and SHALL behave identically to a blank new editor when no prefill is provided.

#### Scenario: Editor opens pre-filled

- **WHEN** the new-device-type editor is opened with an inferred manifest supplied via the prefill source
- **THEN** every editable section SHALL be populated from that manifest, the live preview SHALL reflect it, and Save SHALL post it through the existing system-admin-gated create procedure

#### Scenario: No prefill preserves current behavior

- **WHEN** the new-device-type editor is opened without a prefill source
- **THEN** it SHALL present the existing empty-form defaults
