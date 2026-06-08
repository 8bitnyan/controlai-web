# Draft/Confirm Provisioning UX — Auto-Create Device-Type from Signal

**Date:** 2026-06-05
**Project:** ControlAI (TypeScript monorepo: web + api + db, TimescaleDB)
**Goal:** Design the "generate a reusable definition from a sample, then let the user confirm/edit before it goes live" flow triggered by a button in the canvas claim dialog.

---

## Summary

The recommended flow for ControlAI is **"smart prefill → redirect to the existing admin editor"** (Option C below). When the user clicks the auto-create button in the claim dialog, the API infers a device-type manifest from the incoming signal (firmware signature, signal format, etc.), the frontend navigates to `/admin/device-types/new?prefill=<base64-encoded-manifest>`, the editor hydrates the inferred values, the user reviews/edits, and then explicitly **Saves** (which calls `trpc.deviceType.create` → writes `DeviceType` + `DeviceTypeVersion` with `source: 'CUSTOM'`). No DRAFT staging table needed — the Save-is-Publish model is simpler and matches our current architecture. For idempotency, key by the firmware signature hash with upsert-on-claim semantics.

---

## 1. Draft vs Published Lifecycle

### Prior-Art Patterns

| Pattern | Examples | How It Works | Best For |
|---------|----------|--------------|----------|
| **Soft-draft (Save = Publish)** | Current ControlAI `deviceType.create` | No separate DRAFT status. Creation immediately writes the canonical record. Admin-gated. | Small teams, trusted editors. |
| **Hard-draft with status column** | APIX IoT Device Class `stable`/`deprecated`/`end_of_life`; IBM API Connect `draft`→`staged`→`published` | DB column `status: 'DRAFT' | 'PUBLISHED'`. DRAFT records excluded from production queries. Explicit publish action flips the bit. | Multi-tenant registries, review-gate workflows. |
| **Staging namespace** | Kubernetes CRDs, npm `@scope/package` | Drafts live in a separate namespace (`draft-*` IDs or `@company/draft-*` packages). Promoted by renaming. | Strong isolation, CI/CD gating. |
| **Version-pinned draft** | DTDL `;1` vs `;2` in model ID | Draft is a new version under a `0.x` semver or `-rc.N` prerelease suffix. Promoted by bumping to `1.0`. | When the auto-created type needs to be used immediately in a test context. |

### Applicability to ControlAI

Our current model (`deviceType.create` writes `source: 'CUSTOM'`, `currentVersion: '1.0'`) is **Save = Publish**. The `runtime-registry` indexes every non-deleted `DeviceType`. A DRAFT state would require:

1. Adding a `status` column to the `DeviceType` model (`DRAFT | PUBLISHED`).
2. Filtering DRAFT records out of `listDeviceTypes()`, `hydrateRegistryFromDb()`, and `firmwareToDeviceTypeId()`.
3. Adding a publish mutation to flip `DRAFT → PUBLISHED`.
4. Adding a warning indicator on the editor when editing a draft.

**Verdict: Skip the hard-draft for now.** The editor already requires sysadmin privileges (`systemAdminProcedure`), so the user seeing the pre-filled form is already trusted. If they cancel, nothing is persisted. The Save-is-Publish model is the right starting point. We can add a DRAFT column later if needed (it's a single migration + filter change).

### Key Citations

- **APIX IoT Device Profile** — `device class lifecycle: stable → deprecated → end_of_life`: [IETF draft §1.2.2](https://datatracker.ietf.org/doc/html/draft-rehfeld-apix-iot-01#section-1.2.2)
- **IBM API Connect** — draft → staged → published catalog lifecycle: [IBM Docs](https://www.ibm.com/docs/en/api-connect/cloud/saas?topic=products-publishing-draft-product)
- **AWS IoT Thing Types** — no draft state, immediate write: [AWS Docs](https://docs.aws.amazon.com/iot/latest/developerguide/thing-types.html)
- **Prior art doc** — ControlAI device-type registry analysis: [device-type-registry-prior-art.md](../device-type-registry-prior-art.md)

---

## 2. Idempotency / Dedupe

### The Problem

An unknown firmware signal (e.g., `firmwareTypeCode: 'UNKNOWN_SENSOR_X'`) may arrive multiple times — from the same device on reconnect, from multiple devices of the same type, or during polling intervals. Each arrival could trigger the auto-create button, creating duplicate device-types.

### Prior-Art Patterns

| Pattern | Mechanism | Source |
|---------|-----------|--------|
| **Claim-then-act with unique constraint** | INSERT dedup key into idempotency table with UNIQUE constraint. Success = first claim wins. Duplicate = return existing. | [Salesforce Idempotency](https://sfdcprep.com/salesforce-event-schema-versioning-correlation-idempotency-deduplication/), [Idempotency as Protocol](https://www.tiarebalbi.com/en/blog/idempotency-is-a-protocol-not-a-key) |
| **Firmware-signature derived key** | `sha256(firmwareTypeCode)` as deterministic idempotency key. Same firmware always maps to the same key. | [Stripe-style idempotency keys](https://www.morling.dev/blog/on-idempotency-keys/) |
| **Upsert semantics (unique on signature)** | `INSERT ... ON CONFLICT (auto_match_signature_hash) DO NOTHING` — if a device-type with this auto-match signature already exists, skip creation. | PostgreSQL upsert pattern |
| **Content-based dedup** | Compare payload details (firmwareTypeCode, signal format, port shape) against existing types. | [Salesforce content check](https://sfdcprep.com/salesforce-event-schema-versioning-correlation-idempotency-deduplication/) |

### Recommended: Firmware-Signature Hash Key with Upsert

Since our manifest already has `registrationHints.autoMatchSignature` and `firmwareTypeIds`, the natural idempotency key is derived from the incoming signal's firmware signature.

**Implementation sketch:**

```typescript
// In the auto-create API (new endpoint or extension of deviceType.create):
const sigHash = crypto
  .createHash('sha256')
  .update(incomingSignal.firmwareTypeCode)
  .digest('hex')
  .slice(0, 16); // 16 chars is enough for dedup

// Check if a device-type with this sigHash already exists
const existing = await prisma.deviceType.findFirst({
  where: {
    firmwareSigHash: sigHash,  // new column on DeviceType
    deletedAt: null,
  },
});
if (existing) {
  // Return the existing one — no duplicate created.
  // UI could highlight "This type already exists: {existing.id}"
  return { deviceTypeId: existing.id, alreadyExisted: true };
}

// Proceed with prefill generation
```

**Changes needed in Prisma:**

```prisma
model DeviceType {
  // ... existing fields
  firmwareSigHash String?  @unique  // sha256 prefix of firmwareTypeCode
}
```

This column gets populated when a device-type is auto-created (and optionally also for hand-created types that set `firmwareTypeIds[0]`). It must be nullable because hand-created types may not target a specific firmware.

**Conflict handling in the editor:** If the user modifies a pre-filled form and the `firmwareSigHash` now collides with an existing record, the `create` mutation rejects with a `409 CONFLICT` and the UI shows "This firmware signature already matches device type `{existing.id}` — edit that one instead."

### Key Citations

- **Idempotency protocol with unique constraint** — deep dive on three-phase write (INSERT → work → UPDATE): [Tiare Balbi](https://www.tiarebalbi.com/en/blog/idempotency-is-a-protocol-not-a-key)
- **Claim-then-act in Salesforce** — dedup table with unique key: [Salesforce pattern](https://sfdcprep.com/salesforce-event-schema-versioning-correlation-idempotency-deduplication/)
- **PostgreSQL unique constraint as atomic mutex** — "atomic by construction, no possible race condition": [Brandur Leach via Tiare Balbi](https://www.tiarebalbi.com/en/blog/idempotency-is-a-protocol-not-a-key)
- **Deterministic idempotency keys** — "predictable, business-based keys over random UUIDs": [Gunnar Morling](https://www.morling.dev/blog/on-idempotency-keys/)

---

## 3. Prefill-the-Form UX vs Inline Modal

### The Decision Context

The trigger button lives in the **canvas claim dialog** (`NodeDetailDialog` → `ClaimSection`). The user has just seen an unknown firmware signal in the candidates list and clicks "Create device type." Two UX directions:

### Option A: Inline Modal in the Claim Dialog

```
Pros:
- Keeps user in context (no page navigation)
- Quick: 3-5 field modal, user fills minimal info, done
- Less intimidating for a "just make it work" action

Cons:
- Modal within a dialog = nested modal (UX anti-pattern)
- Device-type editor has ~20 fields across 8 accordion sections
- No NodeLivePreview (current editor has a live preview pane)
- No access to History/versioning panel
- Hard to show breaking-change warnings
- Users can't compare against existing types in the list
```

### Option B: Separate Page (/admin/device-types/new)

```
Pros:
- Full editor: 8 sections, live preview, history, config schema
- Bookmarkable, shareable URL
- Can pre-fill via URL params (clean architecture)
- Breaking-change modal works naturally
- User can navigate away and come back

Cons:
- Context switch: leaves the canvas
- Requires redirect + state serialization
- Slightly more implementation work
```

### Option C (Recommended): Redirect to Pre-filled Existing Editor

**Flow:** Button click → API call to infer manifest → `router.push('/admin/device-types/new?prefill=' + encodeURIComponent(JSON.stringify(inferredManifest)))` → editor's `normalizedInitial` hydrates from URL params.

**Why this wins for our case:**

1. **The editor already supports `initialValue` injection** — `DeviceTypeEditor` accepts `initialValue` and hydrates the form via `useForm({ defaultValues: normalizedInitial })`. We just need to read from URL search params instead of from the tRPC query.
2. **No new UI surface** — we reuse every existing accordion section, the live preview, the validation, the Save button.
3. **The canvas stays as background** — the user can middle-click or Cmd+click to open the editor in a new tab while keeping the canvas open. This is the best of both worlds: the canvas context is preserved.
4. **Auditable** — the inferred manifest is visible in URL params (can be logged), and the actual create goes through the existing audit trail.

**Implementation changes required:**

1. **New page route** (or modify existing `/admin/device-types/new`): Read `searchParams.prefill`, parse JSON, pass as `initialValue` to `DeviceTypeEditor`.
2. **Security:** The `prefill` param must not auto-submit. It's only a suggestion — the user still hits Save, which calls `systemAdminProcedure`.
3. **Fallback:** If `prefill` param is missing or malformed, fall back to `DEFAULT_NEW_VALUE` (current behavior).
4. **Inference endpoint** (new tRPC mutation `deviceType.inferFromSignal` or a pure function): Takes the candidate signal data → returns a partial manifest. The inference logic:
   - Extract `firmwareTypeCode` → derive `id` (slugified), `firmwareTypeIds`, `registrationHints.autoMatchSignature`
   - Extract signal format from payload → set `defaultSignal.format`, `category: 'sensor'`
   - Extract sample rate if available → set `defaultSignal.rateMs`
   - Use generic defaults for `manufacturer`, `visual`, `constraints`
5. **Button wiring** in `ClaimSection`:

```tsx
// In node-detail-dialog.tsx ClaimSection
const inferMutation = trpc.deviceType.inferFromSignal.useMutation();

const handleAutoCreate = async (candidate: ClaimCandidate) => {
  const inferred = await inferMutation.mutateAsync({
    firmwareTypeCode: candidate.firmwareTypeCode,
    payload: candidate.payload,
  });
  const prefill = encodeURIComponent(JSON.stringify(inferred));
  router.push(`/admin/device-types/new?prefill=${prefill}`);
};
```

### UX Decision Matrix (Smashing Magazine + CRUD Interaction Matrix)

| Factor | Modal | Page (our pick) |
|--------|-------|-----------------|
| Form complexity | >6 fields, 8 sections | ✅ Page better |
| Context preservation | User needs canvas behind | ✅ Redirect preserves by leaving canvas open |
| URL significance | No bookmark needed | ✅ Bookmarkable for later review |
| Data dependencies | Nested ports, configSchema | ✅ Page better |
| Frequency | One-time per unknown type | ✅ Page acceptable |

**Key citations:**
- **Smashing Magazine — Modal vs Separate Page:** "Wizards or tabbed navigation within modals doesn't work too well, even in complex enterprise products... standalone pages work best for complex flows.": [Smashing Magazine 2026](https://www.smashingmagazine.com/2026/03/modal-separate-page-ux-decision-tree/)
- **CRUD Interaction Matrix:** "Use full page for 6+ fields, multi-section, tabs. Use modal for 1-5 fields.": [CRUD Interaction Matrix](https://grantmaster.dev/engineering/architecture/crud-interaction-matrix)
- **Form UX best practices — prefilling:** "Smart prefilling is one of the most underused form UX patterns... use prefill for convenience, not surprise.": [OrbitForms 2026](https://orbitforms.ai/blog/form-ux-best-practices)
- **URL-level prefill:** "Let users override every visible prefill — wrong defaults create more friction than blank fields.": [Ezpa.ge Blog](https://blog.ezpa.ge/url-level-personalization-tailoring-one-form-to-many-audiences)

---

## 4. Naming/Versioning Collisions

### The Problem

The inferred `id` (e.g., `unknown-sensor-x`) could collide with:
- An existing device-type with the same `id` (exact match)
- An existing device-type with the same `firmwareTypeIds[0]` (semantic match)
- A built-in type (`source: 'BUILTIN'`) that the user shouldn't overwrite

### Resolution Strategy

**Layer 1 — Id collision detection:**

Before returning the inferred manifest, the inference endpoint checks:

```typescript
const existing = await prisma.deviceType.findUnique({ where: { id: inferredId } });
if (existing && existing.source === 'BUILTIN') {
  // Can't auto-create a type with this id — it's built in.
  // Suggest a suffixed id (e.g., "unknown-sensor-x-v2")
  // OR warn the user in the pre-filled form.
}
```

**Layer 2 — Firmware signature collision (see idempotency §2 above):**

If `firmwareSigHash` already exists, return the existing `deviceTypeId` and the UI shows "Already exists" instead of creating a duplicate.

**Layer 3 — Generated `id` namespace convention:**

Use a consistent prefix for auto-generated types so they're visually distinguishable:

| Strategy | Example | Pro | Con |
|----------|---------|-----|-----|
| **Firmware-code-derived** | `fw-unknown-sensor-x` | Predictable, dedup-friendly | Could collide with user-created types |
| **Hash-suffixed** | `auto-a7f3c92d` | Guaranteed unique | Opaque, hard to identify in lists |
| **User-inferred displayName** | `Unknown Sensor X` | Readable | May not be unique as `id` (but `id` needs unique constraint) |
| **Namespace prefix** | `auto-unknown-sensor-x` | Visually scoped | Users can still create `auto-*` manually |

**Recommendation: `auto-{slugified-firmware-code}` as id.** If the slug collides, append `-2`, `-3`, etc. (like macOS "copy" naming). The editor pre-fills this; the user can override before Save.

**Layer 4 — Semver version collision:**

The `deviceType.create` always sets `currentVersion: '1.0'`. Since this is a new type, no version collision can occur. If we ever support "fork from existing" (clone a built-in type), we'd use the diff engine's `bumpVersion` to start at the next available version.

### Key Citations

- **pnpm catalog naming collision:** "when a commonly used dependency gets multiple versions in the lockfile from parallel commits": [pnpm issue #8643](https://github.com/pnpm/pnpm/issues/8643)
- **operator-framework/catalogd naming clash:** "If multiple catalogs define a package of the same name, there will be a naming clash": [GitHub issue #12](https://github.com/operator-framework/catalogd/issues/12)
- **Semver conflict resolution strategies:** "semver-max, semver-min, semver-ours strategies for resolving version conflicts": [semver-conflict-resolver npm](https://registry.npmjs.org/semver-conflict-resolver)
- **ControlAI device-type-diff version bump:** `bumpVersion` already handles `major.minor` bumping: [device-type-diff.ts](../../../packages/api/src/lib/device-type-diff.ts#L67-L78)

---

## 5. Recommended Flow (Full Sequence)

```
┌──────────────────────────────────────────────────────────────┐
│ CANVAS CLAIM DIALOG                                          │
│                                                              │
│  User sees unknown firmware candidate in ClaimSection        │
│  "Firmware: UNKNOWN_SENSOR_X [Create device type] btn"       │
│                                                              │
│  onClick → trpc.deviceType.inferFromSignal({                  │
│    firmwareTypeCode: 'UNKNOWN_SENSOR_X',                     │
│    payload: {...}                                            │
│  })                                                          │
│                                                              │
│  ┌─ API: inferFromSignal ──────────────────────────────────┐ │
│  │  1. Compute sigHash = sha256('UNKNOWN_SENSOR_X')[0..15] │ │
│  │  2. Check if DeviceType with firmwareSigHash exists     │ │
│  │     → YES: return { deviceTypeId, alreadyExisted: true }│ │
│  │  3. Check if id 'auto-unknown-sensor-x' exists          │ │
│  │     → exists: append '-2', check again (loop up to 99)  │ │
│  │  4. Infer manifest fields:                               │ │
│  │     id: 'auto-unknown-sensor-x' (or -2, -3...)          │ │
│  │     displayName: 'Unknown Sensor X'                     │ │
│  │     manufacturer: '(Inferred)'                          │ │
│  │     model: 'UNKNOWN_SENSOR_X'                           │ │
│  │     category: 'sensor'                                  │ │
│  │     firmwareTypeIds: ['UNKNOWN_SENSOR_X']               │ │
│  │     registrationHints: { autoMatchSignature: 'SENSOR_X' }│ │
│  │     defaultSignal: inferred from payload shape           │ │
│  │     visual: { iconRef: 'gauge', accentColor: '#6366f1' }│ │
│  │  5. Return { inferredManifest, sigHash }                │ │
│  └──────────────────────────────────────────────────────────┘ │
│                                                              │
│  UI branch on response:                                      │
│  ├─ alreadyExisted? → toast("Already exists: {name}")       │
│  │   + offer "Migrate to this type" button (existing flow)  │
│  └─ else → router.push(                                     │
│       `/admin/device-types/new?prefill=${encoded}`           │
│     )                                                        │
│                                                              │
│  Canvas stays open in background tab.                        │
│  User can Cmd+click to open in new tab and keep canvas.      │
│                                                              │
└──────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────┐
│ ADMIN DEVICE-TYPE EDITOR (pre-filled)                        │
│                                                              │
│  URL: /admin/device-types/new?prefill={...}                  │
│                                                              │
│  Editor reads searchParams.prefill → JSON.parse              │
│  → hydrates useForm({ defaultValues: parsedManifest })       │
│                                                              │
│  All 8 accordion sections pre-filled:                        │
│  ✓ Identity: id, displayName, manufacturer, model, category  │
│  ✓ Ports: (empty unless payload hinted at topology)          │
│  ✓ Tags & Connections: (empty)                               │
│  ✓ Visual: icon=gauge, color=#6366f1                         │
│  ✓ Default Signal: rateMs, format, units, range (inferred)   │
│  ✓ Constraints & Registration: autoMatchSignature pre-filled │
│  ✓ Config Schema: (empty)                                    │
│  ✓ i18n: (empty)                                             │
│                                                              │
│  User reviews, edits as needed.                              │
│  User clicks Save → trpc.deviceType.create({ manifest })      │
│    → creates DeviceType(source='CUSTOM') + DeviceTypeVersion  │
│    → emits SSE event → runtime registry reloads               │
│    → redirects to /admin/device-types                        │
│                                                              │
│  If user clicks Cancel → nothing persisted.                  │
│  If user closes tab → nothing persisted.                     │
│                                                              │
└──────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────┐
│ AFTER SAVE                                                    │
│                                                              │
│  - New device-type appears in palette (via runtime-registry) │
│  - Canvas node can be migrated to this type                  │
│  - Future signals with firmwareTypeCode='UNKNOWN_SENSOR_X'   │
│    will auto-match via firmwareToDeviceTypeId()              │
│  - The autoMatchSignature field registers the type for       │
│    signal-level matching                                     │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

---

## 6. Summary of Recommendations

| Concern | Recommendation | Rationale |
|---------|---------------|-----------|
| **Lifecycle** | Save = Publish (no DRAFT status) | Sysadmin gate is sufficient; simpler architecture; DRAFT can be added later if needed |
| **Idempotency** | SHA-256 hash of `firmwareTypeCode` as unique `firmwareSigHash` column | Deterministic dedup prevents duplicate types for same firmware; unique constraint provides atomicity |
| **Dedup UX** | Return existing `deviceTypeId` + "Already exists" toast on collision | Users see the existing type name and can navigate to it |
| **Pre-fill UX** | Redirect to `/admin/device-types/new?prefill={...}` | Reuses existing 8-section editor; canvas stays open; bookmarkable; no new UI surface |
| **Inference** | New `deviceType.inferFromSignal` tRPC mutation | Clean separation of inference from creation; client never needs to construct manifests |
| **Collision — id** | `auto-{slug}` naming with `-2`, `-3` fallback | Human-readable, scoped under `auto-` prefix, deterministic |
| **Collision — built-in** | Block if `id` matches `source: 'BUILTIN'` | Prevent overwriting system types |
| **Collision — version** | Always `1.0` for new types | No conflict possible; diff engine handles updates |

---

## 7. Implementation Touch Points

| File | Change |
|------|--------|
| `packages/db/prisma/schema.prisma` | Add `firmwareSigHash String? @unique` to `DeviceType` model |
| `packages/api/src/routers/deviceType.ts` | Add `inferFromSignal` procedure; optionally extend `create` to accept `_firmwareSigHash` |
| `packages/api/src/lib/device-type-inferrer.ts` | **New file**: pure inference logic — signal → partial manifest |
| `packages/shared-types/src/device-types/schema.ts` | No schema change needed (inferred fields are all existing) |
| `apps/web/app/(app)/admin/device-types/new/page.tsx` | Read `searchParams.prefill`, parse JSON, pass as `initialValue` to `DeviceTypeEditor` |
| `apps/web/components/canvas/nodes/node-detail-dialog.tsx` | Add "Create device type" button in `ClaimSection`; call `inferFromSignal`; handle dedup response |
| `apps/web/components/canvas/nodes/node-detail-dialog.tsx` | Show "Already exists" toast + "Migrate to this type" option |
