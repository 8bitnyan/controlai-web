# device-type-builder Specification (delta)

## ADDED Requirements

### Requirement: Device-type builder routes SHALL be served at /admin/device-types and gated by systemAdminProcedure

The routes `/admin/device-types` (list), `/admin/device-types/new` (create), and `/admin/device-types/[id]/edit` (edit) SHALL be instance-global admin-only surfaces. Every page calls `getServerSession` and verifies `session.user.isSystemAdmin === true`; otherwise redirects to `/sign-in` with a `401` status or returns a 403 response. All tRPC read procedures (`deviceType.list`, `deviceType.get`, `deviceType.allKnownTags`, `deviceType.listVersions`, `deviceType.diffVersions`, `deviceType.countReferences`) use the `protectedProcedure` middleware (any signed-in user can invoke, since canvas reads types). All mutating procedures (`deviceType.create`, `deviceType.update`, `deviceType.delete`, `deviceType.restoreVersion`) use a new `systemAdminProcedure` middleware, defined in `packages/api/src/trpc.ts`, that checks `ctx.session?.user?.isSystemAdmin === true` and throws `TRPCError({ code: 'FORBIDDEN' })` if false.

#### Scenario: Non-system-admin user GET /admin/device-types

- **WHEN** a signed-in user with `isSystemAdmin = false` navigates to `/admin/device-types`
- **THEN** the page SHALL call `getServerSession`, verify the flag, and return a 403 response OR redirect to `/sign-in`
- **AND** no device-type list data SHALL be rendered

#### Scenario: System-admin user GET /admin/device-types

- **WHEN** a signed-in user with `isSystemAdmin = true` navigates to `/admin/device-types`
- **THEN** the page SHALL render the list page with a table of all device types
- **AND** the tRPC `deviceType.list` query SHALL complete with 200

#### Scenario: Non-system-admin tRPC deviceType.create

- **WHEN** an unsigned user or signed-in non-system-admin calls `trpc.deviceType.create.mutate({})`
- **THEN** the procedure SHALL throw `TRPCError` with `code: 'FORBIDDEN'` and message referencing system-admin requirement

#### Scenario: Canvas user reads device types via protectedProcedure

- **GIVEN** a signed-in user with `isSystemAdmin = false`
- **WHEN** the canvas calls `trpc.deviceType.list.useQuery()` to populate the palette
- **THEN** the query SHALL execute with 200 and return all available device types (read-only access)

---

### Requirement: List page SHALL show a filterable table of device types with tag facets and version/source columns

The `/admin/device-types` page SHALL render a sticky search bar, category filter chips, a tag-faceted sidebar (multi-select, showing top-50 tags by frequency), and a main table with pagination (50 rows per page). Table columns: icon (visual.iconRef rendered via lucide), displayName, id, category, manufacturer, model, port-count, tag chips (first 5 with "+N more" overflow), source ('builtin' | 'custom') badge, currentVersion ('M.m'), updatedAt, actions (Edit / Delete / View History). Row click SHALL navigate to edit page. Search input debounces at 250ms and matches displayName + manufacturer + model + tags. Delete action disabled with a tooltip "N devices in use" when references exist (resolved via `deviceType.countReferences` tRPC query).

#### Scenario: Tag-facet click filters table

- **WHEN** a user clicks a tag in the sidebar facet panel (e.g., 'mqtt-stream')
- **THEN** the table filters to show only device types whose `tags` array includes that tag
- **AND** the facet UI shows the tag as selected (checkmark or highlight)
- **AND** the URL query string includes `tags=mqtt-stream` for bookmarkability

#### Scenario: Search debounce and multi-field match

- **GIVEN** the list page is open with 10+ device types
- **WHEN** a user types 'sens' in the search input
- **THEN** after 250ms with no further keystrokes, the table filters to show only types where displayName, manufacturer, model, or tags match 'sens' (case-insensitive)
- **AND** the query result includes only rows matching the filter

#### Scenario: Delete action disabled when references exist

- **GIVEN** a device type with 3 devices currently assigned to it (resolved via `deviceType.countReferences({ id }))
- **WHEN** the user hovers over the Delete action button
- **THEN** the button SHALL be disabled (visually grayed)
- **AND** a tooltip SHALL display "3 devices in use — delete references first"

#### Scenario: Pagination and sticky search bar

- **WHEN** the user scrolls down the 50-row table
- **THEN** the search bar and category chips SHALL remain visible at the top
- **AND** pagination controls (prev/next/page N) SHALL appear at the bottom
- **AND** clicking page 2 fetches the next 50 rows via `deviceType.list({ skip: 50, take: 50 })`

---

### Requirement: Editor page SHALL render a two-column layout — accordion form on the left, live ReactFlow node preview on the right

The `/admin/device-types/[id]/edit` page SHALL display a two-column layout. Left column: a sticky accordion form with sections (Identity / Ports / Tags & Connections / Visual / Default Signal / Constraints / Config Schema / i18n). Each section is collapsible; validation errors SHALL auto-expand the section and scroll into view. Save and Cancel buttons remain sticky at the top-left. Right column: a single React Flow canvas instance (wrapped in `ReactFlowProvider`, containing one `<ReactFlow>` node) rendering the in-progress manifest via the production `device-node.tsx` component. Canvas updates debounced at 200ms on any form field change. The preview node shows all handles in their declared positions, accent color from the visual.accentColor field, and all port labels correctly positioned.

#### Scenario: Form change updates preview within 250ms

- **GIVEN** the editor is open with a sensor device type showing 3 output ports
- **WHEN** the user adds a new port row and sets its id to 'analog-2'
- **THEN** within 250ms the preview node on the right SHALL re-render
- **AND** a fourth output handle SHALL appear on the right side of the node

#### Scenario: Validation error auto-expands accordion section

- **WHEN** the form has a validation error in the Ports section (e.g., duplicate port id)
- **AND** the Ports accordion is collapsed
- **THEN** on form submit attempt, the Ports accordion SHALL auto-expand
- **AND** the error message SHALL be visible
- **AND** the page SHALL scroll the Ports section into view

#### Scenario: Save calls deviceType.update mutation

- **GIVEN** a valid manifest with no validation errors
- **WHEN** the user clicks the Save button
- **THEN** the form SHALL call `trpc.deviceType.update.mutate({ id, manifest })`
- **AND** on success a toast notification SHALL show "Device type updated"
- **AND** the page SHALL close (either redirect to list or show success state)

#### Scenario: Preview node renders with correct accent color and port labels

- **GIVEN** a device type with visual.accentColor = '#f59e0b' and 2 ports named 'power' and 'data'
- **WHEN** the editor page loads
- **THEN** the preview node SHALL display the accent color (amber border or background)
- **AND** each port handle SHALL be labeled 'power' and 'data' respectively (via tooltip or aria-label)

---

### Requirement: Port editor SHALL be a repeating row form with drag-reorder, collapse, and per-row validation

Each port row in the ports[] array SHALL display: drag handle (dnd-kit), chevron-collapse button, port id input (validated against kebab-case regex), direction radio (in|out|bidir), portType select (rs485-bus|mqtt-topic|analog-input|lorawan-uplink|ethernet|usb-serial), maxCount number input, provides TagChipInput, accepts TagChipInput. Collapsed summary line shows: `{id} · {direction} · {portType} · provides:[...] · accepts:[...] · cap:{maxCount}`. Add-port button at bottom appends a new row with default values ({ id: '', direction: 'in', portType: 'rs485-bus', maxCount: 1, provides: [], accepts: [] }). Per-row delete button with a confirm modal. Drag-reorder via @dnd-kit/sortable updates ports[] index order in form state. Per-row validation errors appear inline.

#### Scenario: Duplicate port id rejected at row-level validation

- **WHEN** a form has two port rows both with id 'power'
- **THEN** on blur or submit, the form SHALL show an error "Port id 'power' is already used" on the second row
- **AND** Save button SHALL remain disabled until the conflict is resolved

#### Scenario: Drag reorder persists order

- **GIVEN** a port list with rows [a, b, c] in that order
- **WHEN** the user drags row c to position 1
- **THEN** immediately the preview node on the right SHALL re-render with handles in order [c, a, b]
- **AND** the form state SHALL reflect the new order
- **AND** on Save, the persisted manifest SHALL have ports in order [c, a, b]

#### Scenario: Delete row with confirm modal

- **WHEN** the user clicks Delete on a port row
- **THEN** a modal SHALL appear asking "Delete port 'rs485-1'? This cannot be undone."
- **AND** clicking Confirm SHALL remove the row from ports[]
- **AND** the preview node SHALL immediately hide the corresponding handle

#### Scenario: Collapse summary updates after expand-edit

- **GIVEN** a collapsed port row showing "rs485-1 · out · rs485-bus · provides:[sensor-data] · accepts:[] · cap:1"
- **WHEN** the user expands the row, changes direction to 'bidir', and collapses again
- **THEN** the summary line SHALL update to "rs485-1 · bidir · rs485-bus · provides:[sensor-data] · accepts:[] · cap:1"

---

### Requirement: TagChipInput SHALL be a shadcn Badge + Command wrapper with autocomplete from deviceType.allKnownTags + reserved-tag styling

The component `TagChipInput` is defined at `apps/web/components/ui/tag-chip-input.tsx`. Props: `value: string[]`, `onChange: (next: string[]) => void`, `placeholder?: string`, `disabled?: boolean`. Internally, a Command (cmdk) dropdown SHALL query `trpc.deviceType.allKnownTags.useQuery()` for autocomplete suggestions (returns `string[]` of all unique tags in the database). Reserved tags ('mqtt-stream', 'metric-stream', 'rs485-uplink', '*') are rendered with a distinct badge variant (e.g., muted color + tooltip "reserved"). Type-to-create: pressing Enter or comma commits the input value; invalid tag (not matching kebab-case regex or containing reserved-tag name) shows an inline error. Backspace on an empty input removes the last chip.

#### Scenario: Typing 'rs4' shows autocomplete

- **GIVEN** the TagChipInput is focused with `trpc.deviceType.allKnownTags` returning ['rs485-uplink', 'rs485-bus', 'mqtt-stream', ...]
- **WHEN** the user types 'rs4'
- **THEN** a dropdown SHALL appear with suggestions matching 'rs4' (e.g., 'rs485-uplink', 'rs485-bus')
- **AND** clicking a suggestion OR pressing Enter on a match SHALL add the tag as a chip

#### Scenario: Enter or comma on new string adds chip

- **GIVEN** the input contains 'sensor-' and the autocomplete shows no matches
- **WHEN** the user presses Enter
- **THEN** 'sensor-' SHALL be added as a chip (even if not in the allKnownTags list)
- **AND** the input SHALL clear and refocus
- **AND** similarly, pressing comma (`,`) SHALL also commit the input

#### Scenario: Invalid casing rejected with inline error

- **WHEN** the user types 'Rs485' (capital R) and presses Enter
- **THEN** an error message SHALL appear "Invalid tag format; use lowercase kebab-case"
- **AND** the chip SHALL NOT be added
- **AND** focus SHALL remain in the input

#### Scenario: Reserved tag rendering and tooltip

- **GIVEN** the input has a chip 'mqtt-stream' (a reserved tag)
- **THEN** the badge SHALL render with a distinct style (e.g., muted gray)
- **AND** hovering the chip SHALL show a tooltip "Reserved tag — read-only"
- **AND** the X button to remove the chip SHALL still appear (allowing removal if the user wants)

#### Scenario: Backspace on empty input removes last chip

- **GIVEN** the input has chips ['sensor-data', 'mqtt-stream'] and the text input is empty
- **WHEN** the user presses Backspace
- **THEN** the 'mqtt-stream' chip SHALL be removed
- **AND** the input focus SHALL remain in the input field

---

### Requirement: Config-schema field builder SHALL replace hardcoded SensorDataSchema/GatewayDataSchema and let admins compose per-DeviceType config form fields

A new accordion section "Config Schema" in the editor SHALL allow admins to define custom form fields. UI: a list of fields, each with: name (camelCase regex validation), label (free text), type (string|number|enum|boolean|tags|multi-select), default value (input type-dependent), validation rules (min/max for number, options-list for enum/multi-select, regex for string), required (boolean checkbox). Add-field button appends; per-field delete; drag-reorder. The form serializes to `manifest.configSchema: JsonSchema7Subset` and stores on the DeviceType row. At canvas time, the `node-config-dialog.tsx` component reads `manifest.configSchema` and dynamically renders form fields via `react-hook-form` + shadcn primitives (TextInput / NumberInput / Select / Switch / TagChipInput). The 6 hardcoded `SensorDataSchema`, `GatewayDataSchema`, `BrokerDataSchema`, `IngestDataSchema`, `TsdbDataSchema`, `MonitoringDataSchema` exports in `packages/shared-types/src/node-types.ts` are deleted. A migration script populates `configSchema` for all seeded DeviceType rows, preserving the prior field shapes.

#### Scenario: Builder produces JsonSchema7 subset

- **WHEN** an admin creates a field: name 'tempUnit', label 'Temperature Unit', type 'enum', options ['celsius', 'fahrenheit'], required true
- **THEN** on Save, `manifest.configSchema` SHALL contain a JsonSchema7 object with that field definition
- **AND** the schema SHALL be valid per `JsonSchema7SubsetSchema.parse()`

#### Scenario: node-config-dialog renders dynamic form from configSchema

- **GIVEN** a canvas node with a device type whose configSchema defines 2 fields (tempUnit enum, sampleRateMs number)
- **WHEN** the user opens the node config dialog
- **THEN** the dialog SHALL render exactly 2 form fields matching the configSchema
- **AND** the enum field SHALL show a Select with options ['celsius', 'fahrenheit']
- **AND** the number field SHALL show a NumberInput with min/max constraints

#### Scenario: Save persists configSchema on DeviceType row

- **WHEN** an admin saves a device type with an updated configSchema
- **THEN** the tRPC `deviceType.update` mutation SHALL accept the configSchema in the input
- **AND** the Prisma row `DeviceType.manifest` (Jsonb column) SHALL store the serialized configSchema
- **AND** subsequent fetches of the device type SHALL include the same configSchema

#### Scenario: Migration script populates configSchema for seeded types

- **WHEN** the app boots with an existing `DeviceType` row (e.g., 'mqtt-broker') that was seeded before configSchema existed
- **THEN** a migration script SHALL populate `manifest.configSchema` with the fields from the deleted hardcoded `BrokerDataSchema`
- **AND** the DeviceType row SHALL have both the old manifest fields AND the new configSchema key

---

### Requirement: Every deviceType mutation SHALL write a full diff audit row

On `deviceType.create`, `deviceType.update`, `deviceType.delete`, or `deviceType.restoreVersion`, the server SHALL write an `AuditLog` row with: action ('CREATED'|'UPDATED'|'DELETED'|'RESTORED'), entity 'DeviceType', entityId (the device type's id), before (Jsonb null on create), after (Jsonb null on delete), diff (Jsonb deep diff via npm `deep-diff` or similar), actorUserId, ipAddress (from context), userAgent (from context), createdAt. A History tab on the edit page renders a chronological list of audits (newest-first) with expandable diff viewer using `react-diff-viewer` or similar. The diff viewer shows before/after values in a split or unified view.

#### Scenario: Update generates audit row with diff

- **GIVEN** an existing device type with displayName 'Old Name'
- **WHEN** an admin updates it to displayName 'New Name'
- **THEN** an AuditLog row SHALL be created with: action 'UPDATED', before: {displayName: 'Old Name', ...}, after: {displayName: 'New Name', ...}, diff: {displayName: {from: 'Old Name', to: 'New Name'}}

#### Scenario: Delete sets after=null and before=full manifest

- **WHEN** an admin deletes a device type
- **THEN** an AuditLog row SHALL be created with: action 'DELETED', before: {full manifest}, after: null

#### Scenario: History tab shows entries newest-first

- **GIVEN** a device type with 5 mutation audits: created at T1, updated at T2, updated at T3, deleted at T4, restored at T5
- **WHEN** the user clicks "View History" on the edit page
- **THEN** the history panel SHALL show entries in order [restored@T5, deleted@T4, updated@T3, updated@T2, created@T1]
- **AND** clicking an entry SHALL expand the diff viewer showing before/after

---

### Requirement: Mutations SHALL broadcast a device-type-changed SSE event on the instance:device-types channel

On successful `deviceType.create`, `deviceType.update`, `deviceType.delete`, or `deviceType.restoreVersion`, the server SHALL publish an event on the `instance:device-types` SSE channel: `{ kind: 'device-type-changed', deviceTypeId, version, action }` where action ∈ { 'CREATED', 'UPDATED', 'DELETED', 'RESTORED' }. Connected canvas instances, palette components, and admin sessions subscribe to this channel (as a `protectedProcedure` query, since any signed-in user can listen). On receiving the event, clients invoke `trpc.invalidateQueries(['deviceType.list', 'deviceType.get', 'deviceType.allKnownTags'])` to refresh the local cache. The SSE subscription is set up via a new tRPC subscription route `deviceType.onTypeChanged.subscribe()`.

#### Scenario: Admin update propagates to second open admin session within 1s

- **GIVEN** two browser tabs: Tab A and Tab B, both on `/admin/device-types`
- **WHEN** an admin in Tab A updates a device type and clicks Save
- **THEN** within 1 second, Tab B SHALL receive the SSE event and auto-refresh its list table
- **AND** the updated device type SHALL be reflected in Tab B without a manual page refresh

#### Scenario: Palette refreshes when a custom type is added

- **GIVEN** a canvas with the palette panel open
- **WHEN** an admin creates a new custom device type (via another tab or admin session)
- **THEN** within 1 second the palette in the canvas tab SHALL invalidate its `deviceType.list` cache
- **AND** the new type SHALL appear in the palette's searchable type list

#### Scenario: Tag autocomplete cache invalidated on mutation

- **GIVEN** a TagChipInput field with `deviceType.allKnownTags` query already cached
- **WHEN** an admin adds a new device type with a tag 'new-sensor-type'
- **THEN** within 1 second the SSE event SHALL cause invalidation of `deviceType.allKnownTags`
- **AND** typing in a TagChipInput SHALL fetch the fresh list including 'new-sensor-type'

---

### Requirement: i18n strings SHALL be representable on displayName and port labels as Record<localeCode, string>

Schema additions: `displayNameI18n: Record<string, string> = {}` and per-port `labelI18n: Record<string, string> = {}` in the DeviceType manifest. The `displayName` (raw string) SHALL remain the canonical fallback. The UI prefers `displayNameI18n[currentLocale]` if present, otherwise falls back to `displayName`. An i18n accordion section in the editor surfaces locale-keyed inputs for each translatable field. When the form is submitted, both the raw `displayName` and the i18n keys are stored in the manifest. Canvas nodes read `labelI18n[currentLocale]` and display it on port tooltips; canvas breadcrumbs read `displayNameI18n[currentLocale]` and show it in the node header if available.

#### Scenario: Admin enters Korean displayName

- **WHEN** an admin opens the i18n section and enters Korean text for 'ko' locale in the displayNameI18n field
- **THEN** the form SHALL store both `displayName` (original English) and `displayNameI18n: { ko: 'Korean text', ... }`
- **AND** on Save, the manifest SHALL include both fields

#### Scenario: Missing locale falls back to displayName

- **GIVEN** a device type with displayName 'Temperature Sensor' and displayNameI18n: { ko: '온도 센서' }
- **WHEN** the current browser locale is 'fr' (French, not present in displayNameI18n)
- **THEN** the canvas node header SHALL display 'Temperature Sensor' (the fallback)

#### Scenario: Port label i18n rendered on canvas tooltip

- **GIVEN** a port with label 'power' and labelI18n: { ko: '전원' }
- **WHEN** the canvas locale is set to 'ko'
- **AND** the user hovers over the port handle
- **THEN** the tooltip SHALL display '전원' (the Korean label)
- **WHEN** the canvas locale is 'en'
- **THEN** the tooltip SHALL display 'power' (the fallback)

---

### Requirement: Boot env-var SYSTEM_ADMIN_EMAILS SHALL seed User.isSystemAdmin on bootstrapAdmin only

The `SYSTEM_ADMIN_EMAILS` environment variable is a comma-separated list (e.g., `admin@example.com,ops@example.com`) read during `bootstrapAdmin()` in `packages/api/src/lib/bootstrap-admin.ts`. For each email in the list, if a User with that email exists OR is being created by bootstrapAdmin, the `User.isSystemAdmin` flag SHALL be set to `true`. After `bootstrapAdmin()` returns, the env var is NOT consulted again (subsequent logins do not toggle the flag based on the env var). The default bootstrap admin (from `ADMIN_EMAIL` env var) always becomes a system-admin. In production startup (when `NODE_ENV = 'production'`), the server REFUSES to start unless `SYSTEM_ADMIN_EMAILS` is set to a non-empty value OR an explicit `ALLOW_NO_SYSTEM_ADMIN=true` env is also set (as an escape hatch). Development and test environments do not enforce this check.

#### Scenario: Fresh boot with SYSTEM_ADMIN_EMAILS promotes both users

- **GIVEN** a fresh database and `SYSTEM_ADMIN_EMAILS=alice@corp.com,bob@corp.com`
- **WHEN** `bootstrapAdmin()` is called
- **THEN** User rows for alice@corp.com and bob@corp.com SHALL be created (or updated if they exist)
- **AND** both users SHALL have `isSystemAdmin = true`
- **AND** the default ADMIN_EMAIL user SHALL also have `isSystemAdmin = true`

#### Scenario: Restart with empty env does not demote

- **GIVEN** existing User rows with alice@corp.com (isSystemAdmin: true) and carol@corp.com (isSystemAdmin: false)
- **WHEN** the app restarts with `SYSTEM_ADMIN_EMAILS=` (empty) or the var unset
- **THEN** alice's `isSystemAdmin` SHALL remain `true` (not demoted by the env var)
- **AND** carol's `isSystemAdmin` SHALL remain `false`

#### Scenario: Production refuses start with empty env unless override

- **GIVEN** `NODE_ENV = 'production'` and `SYSTEM_ADMIN_EMAILS` is not set
- **WHEN** the server startup process reaches `bootstrapAdmin()`
- **THEN** the server SHALL log an error and refuse to start
- **AND** the error message SHALL reference "SYSTEM_ADMIN_EMAILS is required in production; set ALLOW_NO_SYSTEM_ADMIN=true to override"
- **WHEN** `ALLOW_NO_SYSTEM_ADMIN=true` is also set
- **THEN** the server SHALL start normally (without promoting any additional system-admins)
