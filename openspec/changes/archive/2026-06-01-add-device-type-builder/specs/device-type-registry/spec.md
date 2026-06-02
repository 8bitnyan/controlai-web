# device-type-registry Specification (delta)

## REMOVED Requirements

### Requirement: Connection validation SHALL be derived from manifests, not from a hardcoded matrix

**Reason**: ProtocolFamily-based protocol-overlap matching is replaced by a simpler Provides/Accepts tag intersection model. The new requirement below supersedes this by providing tag-based connection validation with wildcard support, removing the need for a canonical ProtocolFamily list and the category-derived protocol allowlist.

#### Scenario: Legacy ProtocolFamily-based validateConnection is gone

- **GIVEN** a codebase that imports from `@controlai-web/shared-types/device-types/registry`
- **WHEN** an import statement attempts `import { ProtocolFamily } from '@controlai-web/shared-types'` or references `protocol-families.ts`
- **THEN** the TypeScript compiler SHALL throw `TS2305: Module has no exported member 'ProtocolFamily'` or equivalent
- **AND** the file `packages/shared-types/src/device-types/protocol-families.ts` SHALL be deleted
- **AND** any direct reference to `acceptsProtocols` on port-objects in the existing manifest file tree SHALL fail schema validation and be unreachable at runtime

---

## MODIFIED Requirements

### Requirement: Device-type manifests SHALL be validated by a single Zod schema at registration time

The package `@controlai-web/shared-types` SHALL export `DeviceTypeSchema` (Zod). Every call to `registerDeviceType(manifest)` SHALL call `DeviceTypeSchema.parse(manifest)` and discard any input that fails parsing. The schema SHALL enforce:

- `id` matches `/^[a-z0-9][a-z0-9-]*[a-z0-9]$/` and is unique across the entire registry.
- `category` ∈ `{sensor, gateway, broker, ingest, tsdb, monitoring}`.
- `ports[]` consist only of `DevicePortSchema`-shaped objects with:
  - `portType` ∈ `{rs485-bus, mqtt-topic, analog-4-20ma}` (visual-only; connection validation driven by tags, not port type).
  - `provides: z.array(z.string().regex(/^[a-z*][a-z0-9*-]*$/)).default([])` — kebab-case tag strings (or wildcard `'*'`).
  - `accepts: z.array(z.string().regex(/^[a-z*][a-z0-9*-]*$/)).default([])` — kebab-case tag strings (or wildcard `'*'`).
  - `direction` ∈ `{in, out, bidir}`.
  - `maxCount` (positive integer, connection capacity).
- `visual.iconRef` is a non-empty string; `visual.accentColor` matches `/^#[0-9a-fA-F]{6}$/`.
- Category-specific refinements: `sensor` MUST have `defaultSignal`; `broker` MUST have exactly one port with `provides: ['mqtt-stream']` (not merely `portType: 'mqtt-topic'`); `sensor` ports MAY have any `direction` (in, out, or bidir); `gateway` MUST have at least one `rs485-bus` OR `mqtt-topic` port.
- **REMOVED**: The category-specific refinement forbidding ports on `ingest|tsdb|monitoring`. These categories now declare implicit pipeline ports with reserved tags during seed migration (see ADDED requirement below).

#### Scenario: Valid manifest with provides/accepts tags registers

- **WHEN** a TypeScript module under `packages/shared-types/src/device-types/manifests/**/*.ts` calls `registerDeviceType({ id: 'rs485-sensor-child', category: 'sensor', ports: [{ id: 'input', direction: 'in', portType: 'rs485-bus', provides: [], accepts: ['rs485-modbus-child'], maxCount: 1 }], defaultSignal: { rateMs: 1000, format: 'json', units: 'V', range: { min: 0, max: 24 } }, visual: { iconRef: 'gauge', accentColor: '#10b981' }, ...required fields })`
- **THEN** `getDeviceType('rs485-sensor-child')` SHALL return the parsed manifest
- **AND** the manifest's port SHALL have `{ accepts: ['rs485-modbus-child'] }`
- **AND** `listDeviceTypes({ category: 'sensor' })` SHALL include the manifest

#### Scenario: Manifest with invalid tag string casing rejected

- **WHEN** a manifest is registered with a port containing `accepts: ['Rs485 Bus']` (capital R, space, capital B)
- **THEN** `DeviceTypeSchema.parse` SHALL throw `ZodError` whose `.issues[0].path` references `['ports', 0, 'accepts', 0]` and the message references the regex `/^[a-z*][a-z0-9*-]*$/`
- **AND** the manifest SHALL NOT be added to the registry

#### Scenario: Broker without mqtt-stream provider port rejected

- **WHEN** a manifest with `category: 'broker'` declares `ports: [{ id: 'custom-out', portType: 'mqtt-topic', provides: ['custom-format'], direction: 'out', ... }]` (provides custom-format, not mqtt-stream)
- **THEN** `DeviceTypeSchema.parse` SHALL throw `ZodError` mentioning the broker refinement: "broker MUST have exactly one port with provides: ['mqtt-stream']"
- **AND** the manifest SHALL NOT be added to the registry

---

## ADDED Requirements

### Requirement: Connection validation SHALL be derived from per-port Provides/Accepts tag intersection

`validateConnection(args)` exported from `@controlai-web/shared-types/device-types/registry` SHALL be the single source of truth for whether a candidate edge between two canvas nodes is allowed. The canvas client SHALL call this function from xyflow's `isValidConnection` prop during drag, AND from `onConnect` immediately before mutating store state. The server-side `nodeConfig.save` procedure SHALL NOT independently validate edges; this responsibility lives in the canvas.

`validateConnection` SHALL return `{ ok: true }` only when ALL of the following hold:

1. Both `sourceTypeId` and `targetTypeId` resolve to manifests in the registry.
2. The source's selected port (or the implicit `out` port for categories with auto-injected ports) has `direction` that allows outflow (`out` or `bidir`).
3. The target's selected port (or implicit `in` port) has `direction` that allows inflow (`in` or `bidir`).
4. Either tag-intersection is non-empty: `sourcePort.provides ∩ targetPort.accepts ≠ ∅`, OR either list contains the wildcard `'*'`.
5. `sourceCurrentChildren + 1 ≤ source.port.maxCount` and `targetCurrentParents + 1 ≤ target.port.maxCount`.

#### Scenario: VM with rs485-modbus-child provider connects to sensor input port

- **GIVEN** a canvas with a `daejak-vm` node (category: sensor, provides `['rs485-modbus-child']` on its implicit out port) and a `daejak-main-v1` node (category: gateway) with a sensor-input port accepting `['rs485-modbus-child']`
- **WHEN** `validateConnection({ sourceTypeId: 'daejak-vm', sourcePortId: undefined, sourceCurrentChildren: 0, targetTypeId: 'daejak-main-v1', targetPortId: 'sensor-input', targetCurrentParents: 0 })` is invoked
- **THEN** the result SHALL be `{ ok: true }`

#### Scenario: Wildcard provider matches any accepts

- **GIVEN** a sensor manifest with a port declaring `provides: ['*']`
- **WHEN** `validateConnection` is invoked against any target port, regardless of the target's `accepts` list
- **THEN** the result SHALL be `{ ok: true }` (wildcard matches all)
- **AND** conversely, a target port with `accepts: ['*']` SHALL match any source's `provides`

#### Scenario: Direction mismatch (in→out attempted) rejected

- **GIVEN** a source port with `direction: 'in'` and a target port with `direction: 'out'` (no outflow from source, no inflow to target)
- **WHEN** `validateConnection` is invoked with these ports
- **THEN** the result SHALL be `{ ok: false, code: 'DIRECTION_MISMATCH', reason: <human-readable string referencing both ports> }`

#### Scenario: Capacity exceeded

- **GIVEN** 16 edges already terminate at `daejak-main-v1.rs485-1` (its `maxCount` is 16)
- **WHEN** `validateConnection` is invoked with the same target port and `targetCurrentParents: 16`
- **THEN** the result SHALL be `{ ok: false, code: 'CAPACITY_EXCEEDED', reason: <human-readable string referencing both 16 and rs485-1> }`

#### Scenario: Tag mismatch rejected with TAG_MISMATCH code

- **GIVEN** a source port with `provides: ['mqtt-stream']` and a target port with `accepts: ['metric-stream']` (no intersection)
- **WHEN** `validateConnection` is invoked
- **THEN** the result SHALL be `{ ok: false, code: 'TAG_MISMATCH', reason: 'No intersection between provides ["mqtt-stream"] and accepts ["metric-stream"]' }`

---

### Requirement: Port-less middleware categories SHALL declare implicit pipeline ports with reserved tags

During seed migration of code manifests, the following categories automatically receive injected ports if they declare none. Reserved tag constants SHALL be defined in `packages/shared-types/src/device-types/reserved-tags.ts` and exported as `RESERVED_TAGS`. The tags are:

- `mqtt-stream` — pipe between broker and ingest.
- `metric-stream` — pipe between ingest and tsdb, and tsdb to monitoring.
- `rs485-uplink` — pipe from sensors/gateways up to broker/ingest.

Injected ports:
- **broker**: implicit `out` port (id: `_mqtt_out`, direction: `out`, provides: `['mqtt-stream']`, accepts: `[]`, maxCount: 999) + implicit `in` port (id: `_mqtt_in`, direction: `in`, provides: `[]`, accepts: `['mqtt-stream']`, maxCount: 999).
- **gateway**: implicit `in` port (id: `_uplink_in`, direction: `in`, provides: `[]`, accepts: `['rs485-uplink']`, maxCount: 999) + implicit `out` port (id: `_mqtt_out`, direction: `out`, provides: `['mqtt-stream']`, accepts: `[]`, maxCount: 999).
- **ingest**: implicit `in` port (id: `_mqtt_in`, direction: `in`, provides: `[]`, accepts: `['mqtt-stream']`, maxCount: 999) + implicit `out` port (id: `_metric_out`, direction: `out`, provides: `['metric-stream']`, accepts: `[]`, maxCount: 999).
- **tsdb**: implicit `in` port (id: `_metric_in`, direction: `in`, provides: `[]`, accepts: `['metric-stream']`, maxCount: 999) + implicit `out` port (id: `_metric_out`, direction: `out`, provides: `['metric-stream']`, accepts: `[]`, maxCount: 999).
- **monitoring**: implicit `in` port (id: `_metric_in`, direction: `in`, provides: `[]`, accepts: `['metric-stream', 'mqtt-stream']`, maxCount: 999).

An admin-edited manifest may explicitly declare ports; if it does, the injected ports are NOT applied. Boot-time hydration does NOT modify explicit ports.

#### Scenario: Seed migration of core-generic-broker results in 2 implicit ports

- **GIVEN** a code manifest `core-generic-broker` with `category: 'broker'` and explicitly zero ports
- **WHEN** the app boots and runs seed migration via `hydrateRegistry()`
- **THEN** the in-memory manifest retrieved by `getDeviceType('core-generic-broker')` SHALL have two ports injected: `_mqtt_out` and `_mqtt_in`
- **AND** both ports SHALL be marked as implicit (internal field or comment)
- **AND** the persisted DB `DeviceType` row SHALL store the manifest with injected ports in its normalized form

#### Scenario: PIPELINE_EDGES allowlist removed from registry.ts

- **GIVEN** a codebase whose `registry.ts` previously exported a `PIPELINE_EDGES` constant defining allowed category-pair transitions
- **WHEN** the new tag-based validation is fully deployed
- **THEN** the `PIPELINE_EDGES` constant SHALL be deleted
- **AND** `validateConnection` SHALL derive all constraints from port-level tags, not from a global allowlist
- **AND** no import of `PIPELINE_EDGES` SHALL remain in the codebase

#### Scenario: Admin-edited broker can override implicit ports by declaring explicit ports

- **GIVEN** an admin who uses the device-type-builder UI to edit the `core-generic-broker` manifest
- **WHEN** the admin adds an explicit port `custom-in` with `accepts: ['custom-topic']` and saves
- **THEN** the next boot SHALL NOT inject the default `_mqtt_out` and `_mqtt_in` ports (because the manifest now has explicit ports)
- **AND** the manifest SHALL only have the custom port(s) declared by the admin

---

### Requirement: Device-type catalog SHALL be persisted in a DeviceType table with idempotent boot-time seeding from code manifests

A new Prisma model `DeviceType` with instance-global scope (no orgId FK) SHALL be the authoritative catalog. Fields:

- `id` (text, PK) — unique device-type identifier.
- `source` (enum: `'builtin'` or `'custom'`) — `'builtin'` for code manifests, `'custom'` for admin-created types.
- `category` (enum matching device category).
- `displayName`, `manufacturer`, `model` (text, optional).
- `tags` (text[], nullable) — searchable list of content tags (e.g., `['modbus', 'rs485']`); GIN index.
- `currentVersion` (text, semver-lite format `M.m`) — current active version; defaults to `'1.0'` on first save.
- `deletedAt` (timestamp, nullable) — soft-delete timestamp; Btree index on `(category, deletedAt)` for fast list queries.
- `createdByUserId`, `createdAt`, `updatedAt` (audit fields).

Boot idempotent upsert process:

1. App startup triggers a migration runner that calls `seedDeviceTypesFromCode()`.
2. The function walks all code manifests via `listDeviceTypesFromCode()` (module-time registry read).
3. For each code manifest: `INSERT INTO DeviceType (id, source, ...) VALUES (...) ON CONFLICT (id) DO NOTHING` — creates row only if it does not exist. Rows already in DB (source='builtin' from a prior boot, or source='custom' from admin edits) are NOT modified.
4. Manifest injection (implicit ports) occurs in-memory during hydration; the DB row stores the injected form.

#### Scenario: Fresh DB after boot contains 15 builtin rows

- **GIVEN** an empty DeviceType table
- **WHEN** the app boots with 15 code manifests and runs seed migration
- **THEN** the table SHALL contain exactly 15 rows with `source = 'builtin'`
- **AND** each row's `id`, `category`, `displayName` SHALL match the code manifest
- **AND** `currentVersion` SHALL be `'1.0'` for each row

#### Scenario: DB with admin-edited builtin survives a subsequent boot

- **GIVEN** a DeviceType row with `id='core-generic-sensor'`, `source='builtin'`, and `displayName='Custom Sensor Label'` (manually edited by admin)
- **WHEN** the app boots again with the same code manifest (whose manifest also has `displayName='Core Generic Sensor'`)
- **THEN** the existing row SHALL NOT be modified (ON CONFLICT DO NOTHING applies)
- **AND** `getDeviceType('core-generic-sensor').displayName` SHALL still be `'Custom Sensor Label'`

#### Scenario: New code manifest added in a deploy appears after boot

- **GIVEN** a running app with 15 builtin types in the DB
- **WHEN** a new code manifest `advanced-solar-panel` is added and the app is restarted
- **THEN** after boot, `getDeviceType('advanced-solar-panel')` SHALL return the new manifest
- **AND** the DB SHALL contain 16 rows with `source='builtin'`

#### Scenario: DB with custom-source row and missing-from-code id remains

- **GIVEN** a DeviceType row with `id='custom-humidity-sensor'`, `source='custom'` (created by admin, not in code)
- **WHEN** the app boots and seed migration runs
- **THEN** the custom row SHALL be unchanged
- **AND** `listDeviceTypes()` SHALL include it
- **AND** if the custom type is later deleted (soft-delete), subsequent boots still skip the row (because deletedAt is set)

---

### Requirement: Device-type registry runtime SHALL hydrate from DB on boot and serve in-memory lookups

The in-memory registry Map SHALL be populated at app boot from the DeviceType table, not from module-time `registerDeviceType` calls. The pattern `registerDeviceType` continues to exist ONLY for test code and shall NOT be used at runtime. Module-time function `listDeviceTypesFromCode()` returns the code manifest array (used only by seed).

Boot hydration process:

1. After seed migration (ON CONFLICT DO NOTHING upsert), the app calls `hydrateRegistry()`.
2. `hydrateRegistry()` runs `SELECT * FROM DeviceType WHERE deletedAt IS NULL` and populates the in-memory Map: `id → manifest object`.
3. `getDeviceType(id)` and `listDeviceTypes(filter)` serve from this Map.
4. The Map is NOT reloaded on every request; it is a static in-memory singleton populated once at boot.

On admin mutation (via tRPC procedure in `deviceType.update`, `deviceType.create`, etc.):

1. The procedure updates the relevant DeviceType row in the DB.
2. The procedure then refreshes the affected entry in the in-memory Map (re-fetch from DB or compute in-place).
3. The procedure broadcasts an SSE event to all connected clients instructing them to refresh their local registry view (e.g., palette, node editor).

#### Scenario: hydrateRegistry populates Map on boot

- **GIVEN** a DeviceType table with 15 non-deleted rows
- **WHEN** the app boots and `hydrateRegistry()` is called
- **THEN** the in-memory registry Map SHALL contain all 15 types
- **AND** `listDeviceTypes()` SHALL return all 15 entries immediately (no DB query)

#### Scenario: Admin update reflects in next getDeviceType call

- **GIVEN** an in-memory registry with `core-generic-sensor`
- **WHEN** an admin updates the manifest (via `deviceType.update` tRPC) to change `displayName` to `'New Display'`
- **THEN** the DB row SHALL be updated
- **AND** the in-memory Map entry SHALL be refreshed
- **AND** the next call to `getDeviceType('core-generic-sensor')` SHALL return the updated manifest
- **AND** the old value SHALL be completely overwritten (no stale reads)

#### Scenario: SSE event published on mutation

- **WHEN** the `deviceType.update` tRPC procedure completes a successful mutation
- **THEN** the procedure SHALL publish an SSE event to a broadcast channel (e.g., `deviceTypeUpdated: { id, version }`)
- **AND** all connected clients (canvas palette, admin UI, etc.) SHALL receive the event
- **AND** on receipt, clients MAY refresh their local registry state or listen for a full refresh instruction

---

### Requirement: Every DeviceType edit SHALL produce a DeviceTypeVersion row with semver-lite versioning and breaking-edit detection

A new Prisma model `DeviceTypeVersion` SHALL include fields:

- `deviceTypeId` (text, FK to DeviceType).
- `version` (text, semver-lite format `M.m`; composite PK with deviceTypeId).
- `manifest` (Jsonb) — full snapshot of the manifest at this version.
- `isBreaking` (boolean) — true if this version introduces breaking changes.
- `createdByUserId` (text, FK to User).
- `createdAt` (timestamp).
- `changeNote` (text, optional) — admin's description of the change.

On every edit via `deviceType.update`:

1. Server computes a diff between the submitted manifest and the most recent DeviceTypeVersion row.
2. Server detects breaking conditions:
   - Any port removed (id existed in prior version, absent in new version).
   - Any port id renamed (not possible to detect automatically; admin must use changeNote if intent is rename; treated as remove + add, thus breaking).
   - Any port's `direction` changed (flipped from `in` to `out`, etc.).
   - Any port's `provides` or `accepts` narrowed by set-subtraction (e.g., `['mqtt-stream', 'custom']` → `['mqtt-stream']` is narrowing).
   - Any port's `maxCount` reduced.
   - `category` changed.
3. If any breaking condition met: `isBreaking = true`, prompt admin modal with a summary of breaking issues and require explicit confirmation.
4. Version increment: if `isBreaking`, bump major (e.g., `1.5` → `2.0`); otherwise bump minor (e.g., `1.5` → `1.6`).
5. Initial version on first manifest save is `'1.0'`.
6. Insert a new DeviceTypeVersion row with the manifest snapshot and `isBreaking` flag.

#### Scenario: Safe edit (display name change) bumps 1.0→1.1

- **GIVEN** a DeviceType with `currentVersion = '1.0'` and a prior DeviceTypeVersion row storing the original manifest
- **WHEN** an admin edits only `displayName` (no port changes) and saves
- **THEN** the new version SHALL be `'1.1'` (minor bump)
- **AND** the new DeviceTypeVersion row SHALL have `isBreaking = false`
- **AND** no confirmation modal SHALL be shown
- **AND** `DeviceType.currentVersion` SHALL be updated to `'1.1'`

#### Scenario: Breaking edit (port removed) requires confirm, bumps 1.5→2.0

- **GIVEN** a DeviceType with `currentVersion = '1.5'` and ports `[{id: 'input', ...}, {id: 'output', ...}]`
- **WHEN** an admin submits an update removing the `input` port
- **THEN** the server SHALL detect this as a breaking change
- **AND** SHALL NOT immediately update the DB; instead SHALL return a response indicating breaking changes
- **AND** the admin client SHALL display a modal listing the breaking issues: "Port removed: 'input'"
- **WHEN** the admin reviews and confirms (e.g., clicks a "I Understand" button with the change note)
- **THEN** the server SHALL proceed with the update
- **AND** the new version SHALL be `'2.0'` (major bump)
- **AND** the DeviceTypeVersion row SHALL have `isBreaking = true`

#### Scenario: DeviceTypeVersion row stores full manifest snapshot

- **GIVEN** a saved DeviceType at version `1.2`
- **WHEN** `SELECT manifest FROM DeviceTypeVersion WHERE deviceTypeId = 'x' AND version = '1.2'` is queried
- **THEN** the result SHALL be a complete Jsonb object containing the full manifest (ports, category, visual, defaultSignal, etc.)
- **AND** this snapshot is immutable for auditing and upgrade detection

---

### Requirement: Device-type deletion SHALL be blocked when any Device row or any NodeConfig.nodes JSON reference exists

Soft delete only. `deletedAt` SHALL be set on the DeviceType row; the row is hidden from list APIs but remains queryable by id (so existing Device rows can still resolve their manifest). Pre-delete checks:

1. Count all Device rows with `deviceTypeId = ?`.
2. Count all NodeConfig rows whose `nodes` JSONB contains a reference `{ "data": { "deviceTypeId": "..." } }` matching the target id (use Postgres JSON path query `nodes::jsonb @> '[{"data":{"deviceTypeId": "..."}}]'::jsonb` or equivalent).
3. If either count > 0, return TRPC error `'TYPE_IN_USE'` with both counts in the reason text.

#### Scenario: Delete succeeds when zero references

- **GIVEN** a DeviceType with `id='unused-type'` and zero Device references and zero NodeConfig references
- **WHEN** `deviceType.delete({ id: 'unused-type' })` is invoked
- **THEN** the procedure SHALL set `deletedAt = now()` on the DeviceType row
- **AND** the response SHALL be `{ ok: true }`

#### Scenario: Delete blocked with both counts > 0

- **GIVEN** a DeviceType with 2 Device references and 3 NodeConfig references
- **WHEN** `deviceType.delete` is invoked
- **THEN** the procedure SHALL return `TRPCError({ code: 'PRECONDITION_FAILED', message: 'DeviceType in use: 2 Device(s), 3 NodeConfig(s)' })`
- **AND** the DB row SHALL NOT be modified

#### Scenario: Deleted type still resolves for existing Device rows via getDeviceType

- **GIVEN** a Device row with `deviceTypeId='old-type'` and a DeviceType row for `'old-type'` with `deletedAt = now()`
- **WHEN** `getDeviceType('old-type')` is called (in the context of loading a canvas with an old Device)
- **THEN** the function SHALL return the manifest (with `deletedAt` set, for reference)
- **AND** the Device can still be edited/deleted without orphaning
- **AND** the manifest SHALL NOT appear in `listDeviceTypes()` (which filters out soft-deleted rows)

---

### Requirement: Tag vocabulary SHALL be discoverable via a single aggregated query

A new tRPC procedure `deviceType.allKnownTags` SHALL return `string[]` aggregating all unique tags in the system. The procedure:

1. Queries `SELECT DISTINCT unnest(tags) FROM DeviceType WHERE deletedAt IS NULL` to extract all user-defined tags from the DB.
2. Merges the result with the reserved-tag constants from `reserved-tags.ts` (mqtt-stream, metric-stream, rs485-uplink).
3. Returns a deduplicated, sorted `string[]`.
4. Caches the result server-side for 30 seconds (e.g., using a simple in-memory Map with timestamp).
5. On any DeviceType mutation (create, update, delete), the cache is invalidated immediately.

#### Scenario: Returns union of DB tags plus reserved tags

- **GIVEN** a DeviceType table with types bearing tags `['modbus', 'sensor', 'mqtt']` and the reserved tags `['mqtt-stream', 'metric-stream', 'rs485-uplink']`
- **WHEN** `deviceType.allKnownTags()` is called
- **THEN** the result SHALL include all of: `['modbus', 'metric-stream', 'mqtt', 'mqtt-stream', 'rs485-uplink', 'sensor']` (sorted)
- **AND** duplicates (e.g., 'mqtt' in DB and 'mqtt-stream' reserved) SHALL be deduplicated
- **AND** the result SHALL NOT include tags from soft-deleted types

#### Scenario: Cache hit returns same value within 30s

- **WHEN** `deviceType.allKnownTags()` is called at time `T`
- **THEN** the result is computed and cached with timestamp `T`
- **WHEN** the procedure is called again at time `T + 15s` (before cache expires)
- **THEN** the cached result is returned (no DB query issued)
- **AND** the result is identical to the first call

#### Scenario: Cache invalidated on any deviceType mutation

- **GIVEN** a cached allKnownTags result with tags `['modbus', 'mqtt-stream']`
- **WHEN** `deviceType.update` is called to add a new tag `'canopen'` to a type
- **THEN** the cache SHALL be cleared immediately
- **WHEN** `deviceType.allKnownTags()` is subsequently called
- **THEN** the result SHALL include `'canopen'` (fresh query, not cached)
- **AND** the cache timestamp is reset
