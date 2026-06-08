---
plan_status: approved
last_updated: 2026-06-07T10:27:46.540Z
---
# Simplify Node Builder + Uniform-Signal Connection Model

## Goal
The hardware reality is uniform:
- **Sensors ↔ gateway boards** all communicate over **RS485**.
- **Gateways ↔ ingest** use various transports (LAN / LoRa / …) but the **incoming signal format is identical**.

So the port *type* and per-port *tag* machinery in the device builder is accidental complexity. This change makes the model match reality: a **category-adjacency pipeline** with **uniform signal format**, and a **minimal device-type builder**.

## Decisions (confirmed)
1. **`portType`** → *keep in schema, default `rs485-bus`, hide from the builder.* (No enum removal, no metadata churn.)
2. **Connection validation** → *category-adjacency only.* Drop `provides`/`accepts` tag matching. Keep direction + capacity.
3. **Builder** → *deep redesign to a minimal form.*
4. **Pipeline chain** → `sensor → gateway → broker → ingest → tsdb → monitoring`.

## Category-adjacency matrix
Source category may connect (out → in) to these target categories:

```mermaid
flowchart LR
  sensor --> gateway --> broker --> ingest --> tsdb --> monitoring
```

| Source      | Allowed target |
| ----------- | -------------- |
| sensor      | gateway        |
| gateway     | broker         |
| broker      | ingest         |
| ingest      | tsdb           |
| tsdb        | monitoring     |
| monitoring  | — (terminal)   |

Defined once as `CATEGORY_ADJACENCY` in `packages/shared-types/src/device-types/`. Single source of truth, unit-tested.

## What changes

### 1. Connection validation — `packages/shared-types/src/device-types/registry.ts`
`validateConnectionViaTags` becomes category-first:
1. Resolve source/target manifests → categories (unchanged).
2. **NEW gate:** if `!CATEGORY_ADJACENCY[source.category]?.includes(target.category)` → `{ ok:false, code:'INVALID_CATEGORY_PAIR' }`.
3. Iterate ports for **direction** (out/bidir → in/bidir) and **capacity** (`maxCount`) — **unchanged**.
4. **REMOVE** the `hasTagMatch` step (provides/accepts no longer gate connections).
- `ConnectionValidationResult` codes: keep `INVALID_CATEGORY_PAIR`, `DIRECTION_MISMATCH`, `CAPACITY_EXCEEDED`, `UNKNOWN_DEVICE_TYPE`; `TAG_MISMATCH`/`PROTOCOL_MISMATCH` become unreachable → remove from the union and their tests.
- **Net effect:** strictly *more permissive within the pipeline* (existing valid graphs stay valid) + *adds* the category-pipeline guard (e.g. sensor→ingest now correctly rejected).

### 2. Schema — `packages/shared-types/src/device-types/schema.ts`
- `portType` gains `.default('rs485-bus')` so the builder need not send it.
- `provides`/`accepts` stay in the schema (optional, default `[]`) for backward-compat with existing manifests and node rendering — they are simply **no longer required nor edited** in the builder.
- No removal of fields → existing DB manifests remain valid.

### 3. Builder redesign — `apps/web/components/admin/device-types/`
Strip `device-type-editor.tsx` sections to essentials:
- **Keep:** identity (id, displayName, manufacturer, model, category), visual, constraints, config-schema, i18n, history.
- **Sensor:** show **default-signal** (required by schema).
- **Gateway:** show a single **"센서 연결 수 (RS485 포트)"** numeric → generates N RS485 input ports (`direction:'in'`, `portType:'rs485-bus'`) + one implicit uplink output port. No tag editing.
- **ingest / tsdb / monitoring / broker:** no port editing — rely on `injectImplicitPipelinePorts` (already exists).
- **Remove from UI:** the `tags-connections` section, the `portType` selector, and the per-port `provides`/`accepts` tag editors in `port-row-editor.tsx`. Port row reduces to: id + physical count + (capacity `maxCount` in advanced).
- `DEFAULT_NEW_VALUE` / save-boundary sanitizer: stamp `portType:'rs485-bus'` and empty tags on emitted ports.

### 4. Node rendering — `apps/web/components/canvas/nodes/device-node.tsx`
- Handle coloring currently derives from tags (`collectPortTags`/`getTagColor`). With tags gone from new manifests, fall back to a category/accent-based color. Keep tag-based color when tags exist (non-breaking). No structural change.

## Simulator ripple (risk assessment)
- The simulator's gateway/graph resolution reads **canvas edges (adjacency)**, not port tags — confirmed: tag matching lives only in `validateConnection` (canvas-time guard). Loosening tag matching cannot invalidate existing saved graphs; it only affects what new edges the canvas *permits*.
- Capacity semantics (`maxCount`) are preserved, so per-gateway membership limits are unchanged.
- **Conclusion:** no simulator code change required. Add a regression note to the test plan.

## Migration
- No DB migration needed (`portType` default is schema-level; existing rows already carry a `portType`).
- Existing code manifests keep their tags — harmless. Optionally normalize later; not in scope.

## Task list
- [ ] `adjacency`: add `CATEGORY_ADJACENCY` map + type in shared-types; unit test the matrix.
- [ ] `validation`: rewrite `validateConnectionViaTags` → category gate + direction + capacity; drop tag match; trim result-code union. Update `validate-connection.spec.ts`.
- [ ] `schema`: `portType.default('rs485-bus')`; confirm provides/accepts optional. Update schema tests/snapshots.
- [ ] `builder`: redesign `device-type-editor.tsx` (remove tags-connections, gateway child-count field), simplify `port-row-editor.tsx`/`port-sections-editor.tsx` (drop portType + tag editors), sanitizer stamps defaults. Update editor specs.
- [ ] `node-render`: category/accent color fallback in `device-node.tsx` when no tags.
- [ ] `verify`: typecheck shared-types + web; run device-types, validate-connection, editor, canvas-store suites; manual canvas connect smoke (sensor→gateway ok, sensor→ingest rejected).

## Out of scope
- Removing `portType`/tags from the schema entirely (chose hidden-default).
- Rewriting existing seeded manifests.
- Simulator service changes.