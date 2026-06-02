# Design: add-device-type-builder

## Architecture overview

The device-type system evolves from code-manifest registration to a runtime DB-backed registry with versioning, tagging, and admin UI control. The flow spans three layers: **data layer** (Prisma models), **orchestration layer** (boot upsert, tRPC routers), and **consumer layer** (canvas, apply-planner, admin UI).

### High-level flow diagram

```mermaid
flowchart LR
    subgraph Code ["Code Layer"]
        Manifests["Code Manifests<br/>(packages/shared-types)"]
    end
    
    subgraph Boot ["Boot"]
        Upsert["Boot Idempotent Upsert<br/>(read-only if DB row exists)"]
    end
    
    subgraph DB ["Database Layer"]
        DT["DeviceType<br/>(id, category, tags, version)"]
        DTV["DeviceTypeVersion<br/>(manifest JSONB)"]
        AL["AuditLog<br/>(mutations)"]
    end
    
    subgraph Cache ["Memory Cache"]
        Registry["Registry cache<br/>(getDeviceType, listDeviceTypes)"]
    end
    
    subgraph Consumers ["Consumers"]
        Canvas["Canvas<br/>(validateConnection,<br/>node-palette)"]
        Planner["apply-planner<br/>(manifest resolution)"]
        Device["Device CRUD<br/>(assignment)"]
    end
    
    subgraph AdminUI ["Admin UI Layer"]
        AdminRoute["/admin/device-types<br/>(systemAdminProcedure)"]
        tRPC["tRPC deviceType.*<br/>(list, create, update, delete)"]
        SSE["SSE Broadcast<br/>(instance:device-types)"]
        AdminSessions["Other Admin<br/>Sessions"]
    end
    
    Manifests -->|boot| Upsert
    Upsert -->|upsert if no row| DT
    DT -->|cascade on update| DTV
    DT -->|audit trail| AL
    DT -->|query + cache| Registry
    Registry -->|validateConnection| Canvas
    Registry -->|listDeviceTypes| Canvas
    Registry -->|resolveCategory| Planner
    Registry -->|lookup| Device
    
    AdminRoute -->|mutation| tRPC
    tRPC -->|write| DT
    tRPC -->|write| DTV
    tRPC -->|write| AL
    tRPC -->|emit| SSE
    SSE -->|invalidate| AdminSessions
    SSE -->|invalidate| Registry
```

---

## Data model

### DeviceType table

Stores instance-wide device-type metadata. Soft-delete support allows orphan graceful handling.

```
DeviceType {
  id                  text         PK, regex /^[a-z][a-z0-9-]*$/
  source              enum         'builtin' | 'custom' (builtin = from code manifests; custom = admin-created)
  category            enum         'sensor' | 'gateway' | 'broker' | 'ingest' | 'tsdb' | 'monitoring'
  displayName         text         non-empty, human-readable name
  manufacturer        text         vendor name (e.g., "Daejak", "Generic")
  model               text         device model string
  tags                text[]       flat kebab-case tags with GIN index for autocomplete
  currentVersion      text         semantic version 'M.m' (major.minor), e.g. "1.2"
  deletedAt           timestamptz  nullable; soft-delete marker
  createdByUserId     text         nullable FK User.id (who created custom type; null for builtin)
  createdAt           timestamptz  default now()
  updatedAt           timestamptz  on update

  Indexes:
    @@primary([id])
    @@index([source])
    @@index([category])
    @@index([createdByUserId])
    @@index([deletedAt])  // for soft-delete queries
    @@index([(tags)], type: Gin)  // autocomplete on unnest(tags)
}
```

### DeviceTypeVersion table

Stores all manifest snapshots. Composite PK enforces one row per (deviceTypeId, version).

```
DeviceTypeVersion {
  deviceTypeId        text         FK DeviceType.id (cascade delete)
  version             text         semantic version 'M.m'
  manifest            jsonb        complete manifest JSON (all fields from old schema)
  isBreaking          boolean      true = breaking change; false = backward compatible
  changeNote          text         nullable; optional admin-provided summary
  createdAt           timestamptz  default now()
  createdByUserId     text         nullable FK User.id

  Composite PK: (deviceTypeId, version)
  FK constraint: (deviceTypeId) → DeviceType.id [ON DELETE CASCADE]
  
  Indexes:
    @@index([deviceTypeId])
}
```

### User.isSystemAdmin

Single-column addition to track system admins (instance-wide, not org-scoped).

```
User {
  ...existing fields...
  isSystemAdmin       boolean      @default(false), set during SYSTEM_ADMIN_EMAILS bootstrap
}
```

### AuditLog shape (device-type mutations)

Tracks all mutations for compliance and debugging.

```
AuditLog {
  id                  text         PK cuid()
  action              enum         'device_type_created' | 'device_type_updated' | 'device_type_deleted'
  resourceType        text         'device_type'
  resourceId          text         FK DeviceType.id
  before              jsonb        nullable; old manifest/metadata snapshot
  after               jsonb        nullable; new manifest/metadata snapshot
  actorUserId         text         FK User.id (who made the change)
  ipAddress           text         nullable; requester IP
  createdAt           timestamptz  default now()

  Indexes:
    @@index([resourceType, resourceId])
    @@index([actorUserId])
    @@index([createdAt])
}
```

---

## Tag matching algorithm

Ports use flat `provides: string[]` (outputs) and `accepts: string[]` (inputs) instead of ProtocolFamily. Connection validation is intersection-based with wildcard support.

### Pseudocode: validateConnection

```
function validateConnection(args) {
  let sourcePort = resolve(args.sourcePortId) from source device type
  let targetPort = resolve(args.targetPortId) from target device type
  
  // Resolve port direction (if port is implicit, use category default)
  let sourceDirection = sourcePort.direction ?? 'out'
  let targetDirection = targetPort.direction ?? 'in'
  
  // Direction rules:
  //   out → in:      ✓ allowed
  //   in → out:      ✗ rejected (reverse not allowed)
  //   bidir → in:    ✓ allowed (bidir acts as out)
  //   in → bidir:    ✓ allowed (bidir acts as in)
  //   bidir → bidir: ✓ allowed (both directions)
  //   bidir → out:   ✗ rejected
  //   out → bidir:   ✓ allowed (bidir acts as in)
  
  if !isValidDirection(sourceDirection, targetDirection):
    return { ok: false, code: 'DIRECTION_MISMATCH', reason: '...' }
  
  // Tag matching: check if source provides ∩ target accepts is non-empty
  if !provideAcceptMatch(sourcePort.provides, targetPort.accepts):
    return { ok: false, code: 'TAG_MISMATCH', reason: '...' }
  
  // Capacity check: enforce maxCount on target port
  if args.targetCurrentChildren + 1 > targetPort.maxCount:
    return { ok: false, code: 'CAPACITY_EXCEEDED', reason: '...' }
  
  return { ok: true }
}

function provideAcceptMatch(provides: string[], accepts: string[]): boolean {
  // Wildcards always match
  if provides.includes('*') or accepts.includes('*'):
    return true
  // Otherwise, intersection must be non-empty
  return intersection(provides, accepts).length > 0
}
```

---

## Phased rollout

Five sequential phases, each reversible and guarded by flags/env vars. Success criteria and failure-revert strategies per phase.

### Phase 1: Schema-additive (Migration deployed)
- **What**: Add User.isSystemAdmin, DeviceType, DeviceTypeVersion, AuditLog tables
- **Flags**: None; schema changes only
- **Reversible**: Drop tables and columns in migration down-script
- **Failure revert**: Roll back Prisma migration; redeploy prior schema

### Phase 2: Dual-mode validation (USE_TAG_VALIDATION=true)
- **What**: Boot upsert populates DeviceType+Version from code manifests; canvas validates connections using tag rules (new) AND ProtocolFamily rules (old) in parallel; dual-write to both `acceptsProtocols` and `accepts` JSON fields
- **Flags**: USE_TAG_VALIDATION environment variable (default: false)
- **Reversible**: Keep ProtocolFamily intact; turn flag off to ignore tag validation
- **Failure revert**: Set USE_TAG_VALIDATION=false; canvas reverts to ProtocolFamily-only validation; tag writes ignored

### Phase 3: ProtocolFamily deletion (USE_TAG_VALIDATION=true enforced)
- **What**: Remove ProtocolFamily enum and code from schema; enforce tags-only validation; delete dual-write code
- **Flags**: USE_TAG_VALIDATION must be true; env flag removed (mandatory)
- **Reversible**: Requires code rollback to restore ProtocolFamily enum
- **Failure revert**: Code rollback; redeploy prior version with ProtocolFamily support

### Phase 4: Admin UI and SYSTEM_ADMIN role (systemAdminProcedure guarded)
- **What**: Boot admin upsert runs for SYSTEM_ADMIN_EMAILS; `/admin/device-types` routes active; SSE broadcast enabled
- **Flags**: SYSTEM_ADMIN_EMAILS env var (comma-separated emails, seeded once on bootstrap)
- **Reversible**: Routes guarded by procedure; removing emails from env does NOT revoke existing isSystemAdmin flags (requires SQL)
- **Failure revert**: Unset SYSTEM_ADMIN_EMAILS; admin routes become unreachable (403); DB flag persists but inactive

### Phase 5: Canvas version refs and upgrade flow (NodeConfig.deviceTypeVersion field)
- **What**: Canvas show "upgrade available" badge; per-node upgrade dialog with port-id mapping; app-layer migration populates NodeConfig.nodes[].deviceTypeVersion
- **Flags**: None; feature-complete and non-breaking
- **Reversible**: Unused field, transparent to existing nodes
- **Failure revert**: Roll back app-layer migration; field persists but ignored by canvas

---

## Versioning algorithm

Breaking-change detection compares old and new manifests to decide semver-lite `M.m` version bumps.

### Diff algorithm (pseudocode)

```
function diffManifest(old: Manifest, new: Manifest): 
  { isBreaking: boolean; issues: BreakingIssue[] }
{
  let issues = []
  
  // Port removal is breaking
  for oldPort in old.ports:
    if !new.ports.find(p => p.id === oldPort.id):
      issues.push({ kind: 'port_removed', portId: oldPort.id })
  
  // Port rename (by ID) is breaking
  for oldPort in old.ports:
    let newPort = new.ports.find(p => p.id === oldPort.id)
    if newPort and oldPort.direction !== newPort.direction:
      issues.push({ kind: 'direction_flipped', portId: oldPort.id })
  
  // Narrowing accepts/provides is breaking
  for oldPort in old.ports:
    let newPort = new.ports.find(p => p.id === oldPort.id)
    if newPort:
      if !includes(newPort.accepts, oldPort.accepts):
        issues.push({ kind: 'accepts_narrowed', portId: oldPort.id })
      if !includes(newPort.provides, oldPort.provides):
        issues.push({ kind: 'provides_narrowed', portId: oldPort.id })
  
  // Reduced capacity is breaking
  for oldPort in old.ports:
    let newPort = new.ports.find(p => p.id === oldPort.id)
    if newPort and newPort.maxCount < oldPort.maxCount:
      issues.push({ kind: 'capacity_reduced', portId: oldPort.id })
  
  // Category change is breaking
  if old.category !== new.category:
    issues.push({ kind: 'category_changed' })
  
  let isBreaking = issues.length > 0
  
  // If breaking, bump major; else bump minor
  let oldVersion = parseSemver(deviceType.currentVersion)  // e.g., "2.3" → {major: 2, minor: 3}
  let newVersion = isBreaking 
    ? { major: oldVersion.major + 1, minor: 0 }
    : { major: oldVersion.major, minor: oldVersion.minor + 1 }
  
  return {
    isBreaking,
    issues,
    nextVersion: formatSemver(newVersion)  // e.g., "3.0" or "2.4"
  }
}
```

### Breaking-change UX

When `diffManifest().isBreaking === true`:
1. Admin UI shows a modal listing all breaking issues (port removed, direction flipped, etc.)
2. Require explicit checkbox confirmation: "I understand this is a breaking change"
3. Auto-increment version to next major (e.g., 2.3 → 3.0)
4. Store `isBreaking: true` in DeviceTypeVersion row
5. Canvas shows "upgrade available" badge for nodes using old version; per-node migration dialog

When `diffManifest().isBreaking === false`:
1. Auto-bump minor version (e.g., 2.3 → 2.4)
2. Silent update (no confirmation modal)
3. Store `isBreaking: false` in DeviceTypeVersion row
4. Existing nodes with old version still work (backward compatible)

---

## Admin UI components

The `/admin/device-types` page uses a two-column layout (form left, preview right) and reusable components for tag/port editing.

### Main components

- **DeviceTypeListPage** (`/admin/device-types`)
  - Props: `orgId`, `instanceId`
  - State: filter (category, search), pagination, selected type
  - Renders: filterable table, tag-faceted sidebar, new-type button

- **DeviceTypeEditorPage** (`/admin/device-types/[id]/edit`, `/admin/device-types/new`)
  - Props: `deviceTypeId?`, `instanceId`
  - State: form data (manifest), isDirty, isBreakingDetected
  - Renders: accordion form (left), device-node live preview (right), confirm breaking-change modal

- **PortRowEditor** (sub-component of editor)
  - Props: `port: DevicePort`, `onUpdate`, `onDelete`
  - State: expanded boolean, dnd-kit active drag
  - Renders: @dnd-kit drag handles, collapsed summary, expanded form fields (id, direction, provides[], accepts[], maxCount)

- **TagChipInput** (custom shadcn Badge + Command)
  - Props: `value: string[]`, `onChange`, `placeholder`, `reserved: string[]`
  - State: input text, autocomplete matches from DB
  - Query: `SELECT DISTINCT unnest(tags) FROM DeviceType LIMIT 100`
  - Renders: badge chips, Command.Item list for autocomplete, reserved tags in muted style

- **ConfigSchemaFieldBuilder** (new)
  - Props: `schema: JSONSchema`, `onChange`
  - State: form state (react-hook-form)
  - Renders: dynamic field rows for schema properties (string, number, object, array)

- **NodeLivePreview** (wrapper of device-node.tsx)
  - Props: `manifest: Manifest`
  - Renders: a standalone canvas with one preview node, showing ports + visual styling

---

## SSE broadcast surface

Mutations on `/admin/device-types` broadcast to all connected admin sessions in real-time. Reuses `stream-service` from `packages/api/src/routers/stream.ts`.

### Event shape

```
Event: instance:device-types
Kind: 'device-type-changed' | 'device-type-deleted'
Payload: {
  kind: 'device-type-changed' | 'device-type-deleted'
  deviceTypeId: string
  version?: string              // only for 'changed'
  action: 'created' | 'updated' | 'deleted'
  timestamp: ISO8601
  actorUserId: string
}
```

### Subscribers

- Canvas: listens to invalidate getDeviceType() cache on 'changed' or 'deleted'
- Node-palette: reloads list on any mutation
- Admin list page: reloads table
- Other connected admin sessions: toast notification + refresh

---

## Tradeoffs and ADR-style decisions

### ADR 1: Flat kebab-case tags vs. namespaced colons

**Context**: ProtocolFamily forced a fixed enum (mqtt-topic, rs485-bus, analog-4-20ma). Real-world devices need flexible runtime extensibility (e.g., "modbus-rtu-custom-variant", "4-20ma-dc-biased").

**Decision**: Flat kebab-case tags (`provides: string[]`, `accepts: string[]`) with no hierarchy; wildcards for broad matches.

**Consequences**: 
- ✓ Simple intersection matching; no namespace resolution complexity
- ✓ Admin can add tags at runtime without schema change
- ✗ Loss of hierarchical matching (e.g., `modbus/*` would not match `modbus-rtu-variant`); mitigated by wildcard `*`
- ✗ No automatic tag suggestions for new ports; requires manual lookup or schema docs

### ADR 2: Boot upsert idempotency — preserve-admin-edits vs. always-overwrite

**Context**: Manifests in code are the source of truth for builtin types. But admins may customize builtin types (edit tags, adjust ports). A new code deploy brings new manifest versions.

**Decision**: Boot upsert checks `IF NOT EXISTS` on DeviceType row; if row already exists in DB, do NOT overwrite. Admins' edits are preserved. Only new manifests from code are inserted.

**Consequences**:
- ✓ Admin customizations survive code deployments
- ✓ Idempotent: multiple boot runs are safe
- ✗ Code changes to a builtin manifest do NOT auto-propagate; requires manual edit or SQL
- ✗ Admins must watch release notes to apply code-side manifest improvements

### ADR 3: Semver-lite (M.m) vs. monotonic int vs. content hash

**Context**: Nodes in canvas reference specific device-type versions for upgrade tracking and breaking-change warnings.

**Decision**: Semantic version `M.m` (major.minor, e.g., "2.4"); monotonic int on minor; major bumped on breaking changes; human-readable and signals compatibility risk.

**Consequences**:
- ✓ Human-readable version strings in UI and logs
- ✓ Breaking signal (major bump) is visible at a glance
- ✗ Requires admin discipline (no auto-increment if manually edited); mitigation: UI validates format regex
- ✗ Three-part semver (patch) dropped for simplicity

### ADR 4: Delete-block on canvas-JSON references — O(N) scan cost accepted

**Context**: A device-type can be deleted only if no Device OR NodeConfig.nodes JSON references it. Checking NodeConfig requires an O(N) JSON scan across all NodeConfigs.

**Decision**: Accept O(N) scan cost; device-type mutations are low-frequency (admin actions), and NodeConfig count is moderate (hundreds per org). Validate at delete time only, not on read.

**Consequences**:
- ✓ Prevents orphan device-types and ensures referential integrity
- ✓ Transparent to canvas users (validation is backend-only)
- ✗ Delete operation is slower than a simple FK check; acceptable given low mutation volume
- ✗ If NodeConfig count grows to millions, may require async background job; deferred to future optimization

### ADR 5: SYSTEM_ADMIN_EMAILS seeded once vs. synced every login

**Context**: System admins are bootstrapped from `SYSTEM_ADMIN_EMAILS` env var. Ops may rotate admins; currently requires SQL to update User.isSystemAdmin.

**Decision**: Seed `SYSTEM_ADMIN_EMAILS` once during bootstrap (`bootstrapAdmin()` on first app start). Do NOT resync on every login.

**Consequences**:
- ✓ Predictable and auditable (one-time bootstrap event logged)
- ✓ Avoids repeated env-var parsing on every request
- ✗ Operational burden: admin rotation requires SQL (`UPDATE User SET isSystemAdmin = false WHERE email IN (...)`); no UI self-serve
- ✗ Emergency revocation of a compromised admin account requires DB access; mitigated by clear operational runbook

### ADR 6: PortType retained as visual-only metadata

**Context**: PortType (icon ref, color) was tied to connection validation via ProtocolFamily. Tags decouple validation from visuals. Removing PortType entirely would regress icon/color rendering.

**Decision**: Keep PortType as a visual-only field on ports; do NOT use it for connection validation. Validation is purely tag-based.

**Consequences**:
- ✓ Icon and color metadata are preserved; UI does not regress
- ✓ Gradual migration: code can keep PortType; canvas just ignores it for validation
- ✗ Slight schema duplication (icon can come from PortType or manifest visual field); mitigated by clear field ownership (PortType for legacy, manifest for new)

### ADR 7: Per-DeviceType configSchema vs. hardcoded SensorDataSchema/etc

**Context**: Currently, node-config dialogs use hardcoded schema per category (SensorDataSchema, GatewayDataSchema, etc.). Device-type builder must allow runtime schema customization.

**Decision**: Each DeviceType manifest carries a `configSchema: JSONSchema` field. Node-config-dialog renders form fields dynamically from schema using react-hook-form + Zod.

**Consequences**:
- ✓ Admins can customize config fields at runtime without code change
- ✓ Backward compatible: existing categories have a default schema
- ✓ Visual field builder in admin UI generates schema JSON
- ✗ Requires react-hook-form + @hookform/resolvers as new dependencies
- ✗ Dynamic schema rendering is more complex than hardcoded forms; mitigated by field-builder UI and schema validation

---

## Failure modes & rollbacks

### Scenario: Boot upsert finds a builtin row missing in code

**What happens**: Code manifest exists in a prior version but was removed in a new deploy. Boot upsert attempts to re-create it, but the row already exists in DB.

**Action**: Skip upsert (idempotent check). Do NOT delete the DB row; instead, log a warning: `"Device-type 'old-type' in DB but not in code manifests; keeping row for backward compatibility."` Canvas can still reference it; admins must manually delete or archive if no longer needed.

**Mitigation**: Track manifest removals in changelog; ops reviews breaking changes before deploy.

---

### Scenario: Tag DB write succeeds but version write fails

**What happens**: `DeviceType` row is inserted, but `DeviceTypeVersion` insert hits a constraint or timeout.

**Action**: Both writes are in a single transaction. If version insert fails, the entire transaction rolls back; DeviceType row is NOT persisted. Admin receives error modal and can retry.

**Mitigation**: Ensure transaction isolation level covers both inserts; validate manifest schema before attempting write.

---

### Scenario: SYSTEM_ADMIN_EMAILS is empty in production

**What happens**: No system admins are seeded. Admin UI is completely inaccessible (all routes return 403).

**Action**: App refuses to start if SYSTEM_ADMIN_EMAILS is empty AND no User with isSystemAdmin=true exists in DB. Explicit env flag acceptance required: `ALLOW_EMPTY_ADMIN_EMAILS=true` to override. Logs warning: `"No system admins configured; admin routes inaccessible."`.

**Mitigation**: Ops runbook requires explicit acknowledgment of empty admins; bootstrap script validates env and fails loudly.

---

### Scenario: Port-id rename detected but no breaking-change dialog shown

**What happens**: Admin edits a port's `id` field (e.g., "rs485-1" → "rs485-a"). Diff algorithm detects this as port removal + addition, flagging breaking change.

**Action**: Breaking-change modal is shown with issues: "Port 'rs485-1' removed; port 'rs485-a' added." Admin must confirm. Version is bumped to next major.

**Mitigation**: Document that port-id is immutable; renaming is considered breaking. Canvas shows upgrade-available badge for nodes using old version; per-node migration dialog maps old port-id to new one.

---

## Open questions (reserved for implementation discovery)

1. **Exact DnD-kit accessibility API surface**: @dnd-kit supports keyboard navigation (arrow keys, Enter to drop). Confirm WCAG 2.1 AA compliance for port reordering in admin UI.

2. **Rate-limit policy on tag autocomplete queries**: TagChipInput issues `SELECT DISTINCT unnest(tags)` on each keystroke. Should this be debounced, throttled, or rate-limited per user? Deferred to performance testing.

3. **Manifest schema versioning**: Currently, manifest JSON is a flat JSONB. If manifest shape evolves (e.g., new field added), how do we handle old rows? Schema migration strategy TBD.

4. **Canvas migration UX for breaking changes**: When upgrading a node from version 1.0 to 2.0 with breaking changes, the dialog shows port-id mapping. How does the user know which old port maps to which new port? Confirm UX once port-id rename is common in practice.

5. **Soft-delete retention policy**: DeviceType rows with `deletedAt` set are kept in DB indefinitely for audit purposes. Should there be a retention period (e.g., 90 days) after which rows are permanently deleted? Deferred to ops policy.

6. **SSE broadcast scope**: Currently, SSE broadcasts to all connected admin sessions on the `instance:device-types` channel. Should updates be org-scoped instead of instance-wide? Depends on future multi-tenant admin use case.
