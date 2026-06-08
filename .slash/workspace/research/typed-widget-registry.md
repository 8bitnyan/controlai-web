# Research: Type-Safe Widget Registry & Config-Panel System for Dashboards
**Date**: 2026-06-08

## Summary

This document captures best-practice patterns for implementing a fully type-safe widget registry and config-panel system in TypeScript/React. The core approach uses **discriminated unions** (tagged by `type`) as the backbone, a **generic registry map** keyed by widget type, and a **data-driven config panel** that either renders per-type components or consumes declarative field schemas. Real-world validation comes from Grafana's panel plugin system, NocoDB's dashboard SDK, and the TypeScript compiler's `satisfies` / `assertNever` / `never` exhaustiveness patterns.

---

## 1. Foundational Type Patterns

### 1.1 Discriminated Union for Widget Configs

The central idea: each widget type has its own config shape, and all are held together by a discriminated union where `type` is the discriminant.

```typescript
// ─── Widget type discriminant ───
export type WidgetType = 'gauge' | 'chart' | 'table' | 'metric' | 'text';

// ─── Per-type config interfaces ───
export interface GaugeConfig {
  type: 'gauge';
  min: number;
  max: number;
  threshold?: number;
  unit?: string;
}

export interface ChartConfig {
  type: 'chart';
  chartType: 'bar' | 'line' | 'pie';
  xField: string;
  yField: string;
  stacked?: boolean;
}

export interface TableConfig {
  type: 'table';
  columns: string[];
  pageSize: number;
  sortable?: boolean;
}

// ─── The discriminated union ───
export type WidgetConfig = GaugeConfig | ChartConfig | TableConfig | MetricConfig | TextConfig;
```

**Key rule**: the discriminant property (`type`) must be a **string literal type** (`'gauge'`), not `string`. Otherwise TypeScript cannot narrow.

**Source**: [Stanza - Discriminated Unions](https://www.stanza.dev/concepts/typescript-discriminated-unions) — "The discriminant must be a literal type — if it's typed as plain `string`, narrowing won't work."

### 1.2 Exhaustiveness Checking with `assertNever`

Every switch over `config.type` must end with a `never` default to catch new widget types at **compile time**:

```typescript
export function assertNever(value: never, message?: string): never {
  throw new Error(message ?? `Unexpected value: ${value}`);
}

function renderWidget(config: WidgetConfig): React.ReactNode {
  switch (config.type) {
    case 'gauge':
      return <GaugeWidget config={config} />;  // config narrowed to GaugeConfig
    case 'chart':
      return <ChartWidget config={config} />;   // config narrowed to ChartConfig
    case 'table':
      return <TableWidget config={config} />;   // config narrowed to TableConfig
    case 'metric':
      return <MetricWidget config={config} />;
    case 'text':
      return <TextWidget config={config} />;
    default:
      assertNever(config);  // 🔒 Compile error if a new type is added but not handled
  }
}
```

Microsoft's VS Code codebase [uses `assertNever` extensively](https://github.com/microsoft/vscode/blob/main/src/vs/base/common/assert.js) via `import { assertNever } from '../../../../base/common/assert.js'`. The TypeScript compiler itself [uses `Debug.assertNever`](https://github.com/microsoft/TypeScript/blob/main/src/services/refactors/moveToFile.ts#L430) internally.

### 1.3 The `satisfies` Operator for Registry Definitions

When building the registry object literal, use `satisfies` instead of a type annotation to preserve literal types for later `keyof` / `typeof` usage:

```typescript
// ✅ GOOD: satisfies keeps literal types
export const widgetRegistry = {
  gauge: { label: 'Gauge', defaultSize: { w: 2, h: 2 } },
  chart: { label: 'Chart', defaultSize: { w: 4, h: 3 } },
  table: { label: 'Table', defaultSize: { w: 6, h: 4 } },
} satisfies Record<WidgetType, { label: string; defaultSize: { w: number; h: number } }>;

type RegistryKeys = keyof typeof widgetRegistry; // 'gauge' | 'chart' | 'table' (NOT string)

// ❌ BAD: type annotation widens to string
const widgetRegistry2: Record<string, { label: string }> = { /* ... */ };
// typeof widgetRegistry2[key] is { label: string } — lost literal relationship
```

**Source**: [Medium - TypeScript's "satisfies": Patterns You'll Actually Use](https://medium.com/@sparknp1/typescript-satisfies-patterns-you-ll-actually-use-a4d58fea19a9) (Nov 2025) — "Check that an expression conforms to a type **without changing** the expression's inferred type."

---

## 2. Registry Architecture

### 2.1 Central Registry Type

```typescript
// ─── Widget component & config panel pairing ───
export interface WidgetRegistration<C extends WidgetConfig = WidgetConfig> {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  defaultConfig: C;
  defaultSize: { w: number; h: number };
  component: React.ComponentType<{ config: C; onConfigChange?: (config: C) => void }>;
  configPanel?: React.ComponentType<{ config: C; onChange: (config: C) => void }>;
  // Optional: declarative schema for data-driven config panel
  configFields?: ConfigFieldDefinition<C>[];
}

// ─── Map type: WidgetType → Registration ───
// Using a mapped type ensures every WidgetType has an entry.
export type WidgetRegistryMap = {
  [K in WidgetType]: WidgetRegistration<Extract<WidgetConfig, { type: K }>>;
};
```

With the mapped type `WidgetRegistryMap`, if you add `'area'` to `WidgetType` but forget to add an entry, TypeScript **errors** at the variable declaration site.

**NocoDB's approach** (real-world example): they use a parallel definition — `WidgetTypes` enum, per-type interfaces, and a conditional `WidgetType<T>` type that maps the discriminant to the correct type pair. See [nocodb/nocodb dashboard types](https://github.com/nocodb/nocodb/blob/develop/packages/nocodb-sdk/src/lib/dashboard/index.ts):

```typescript
// From NocoDB's dashboard SDK:
export type WidgetType<T extends WidgetTypes = WidgetTypes> =
  T extends WidgetTypes.CHART   ? ChartWidgetType
  : T extends WidgetTypes.TABLE  ? TableWidgetType
  : T extends WidgetTypes.METRIC ? MetricWidgetType
  : T extends WidgetTypes.GAUGE  ? GaugeWidgetType
  : T extends WidgetTypes.TEXT   ? TextWidgetType
  : T extends WidgetTypes.IFRAME ? IframeWidgetType
  : never;
```

### 2.2 Registry as First-Class Object (vs. Class)

A plain object + `satisfies` is simpler and more type-safe than a class-based registry:

```typescript
const registry = {
  gauge: {
    label: 'Gauge',
    icon: GaugeIcon,
    defaultConfig: { type: 'gauge', min: 0, max: 100, unit: '%' },
    defaultSize: { w: 2, h: 2 },
    component: GaugeWidget,
    configFields: [
      { key: 'min', label: 'Minimum', type: 'number', defaultValue: 0 },
      { key: 'max', label: 'Maximum', type: 'number', defaultValue: 100 },
      { key: 'unit', label: 'Unit', type: 'text', defaultValue: '%' },
      { key: 'threshold', label: 'Threshold', type: 'number', optional: true },
    ],
  },
  chart: {
    label: 'Chart',
    icon: ChartIcon,
    defaultConfig: { type: 'chart', chartType: 'bar', xField: '', yField: '' },
    defaultSize: { w: 4, h: 3 },
    component: ChartWidget,
    configFields: [
      { key: 'chartType', label: 'Chart Type', type: 'select', options: ['bar', 'line', 'pie'] },
      { key: 'xField', label: 'X Field', type: 'text' },
      { key: 'yField', label: 'Y Field', type: 'text' },
    ],
  },
  table: {
    label: 'Table',
    icon: TableIcon,
    defaultConfig: { type: 'table', columns: [], pageSize: 20 },
    defaultSize: { w: 6, h: 4 },
    component: TableWidget,
  },
  // ...
} satisfies WidgetRegistryMap;

// Helper: look up a registration by discriminated union
export function getWidgetRegistration<C extends WidgetConfig>(
  config: C
): WidgetRegistration<C> {
  return registry[config.type] as WidgetRegistration<C>;
  // Note: the cast is safe because the mapped type guarantees the match.
  // An alternative is a custom type guard.
}
```

### 2.3 Avoiding `as any` When Narrowing

The above approach works because `config.type` is the discriminant and `registry[config.type]` is typed as `WidgetRegistryMap[typeof config.type]`. In the renderer, this is completely safe without casts:

```typescript
export function WidgetRenderer({ config, onConfigChange }: {
  config: WidgetConfig;
  onConfigChange?: (config: WidgetConfig) => void;
}) {
  // Get registration — TypeScript narrows config.type to the specific literal
  const reg = getWidgetRegistration(config);

  // reg.component is typed as React.ComponentType<{ config: typeof config; ... }>
  // No `as any` needed because the mapped type aligns config types with components.
  return <reg.component config={config} onConfigChange={onConfigChange} />;
}
```

**If you use a class-based registry** (common in Angular/NgRx ecosystems), you lose this automatic narrowing. See [microsoft/azuredatastudio's `DashboardWidgetRegistry`](https://github.com/microsoft/azuredatastudio/blob/main/src/sql/platform/dashboard/browser/widgetRegistry.ts) for an imperative pattern — this approach does require internal casts.

---

## 3. Config Panel: Data-Driven vs. Per-Type Component

### 3.1 Tradeoffs

| Approach | Pros | Cons |
|----------|------|------|
| **Declarative `configFields` schema** | Single generic `ConfigPanel`; adding new widget type = just add a `configFields` array. Ideal for simple fields (text, number, toggle, select). | Awkward for complex validation dependencies, conditional visibility, or custom layout. Schema DSL must be invented/maintained. |
| **Per-type `<GaugeConfigPanel />` component** | Full flexibility — any UI, any validation logic, any layout. Each panel is a normal React component. | More boilerplate; one more file per widget type. Easy to forget a type in the switch. |
| **Builder pattern (Grafana-style)** | Declarative but extensible; supports custom editors per field while keeping a common loop. | Requires a builder abstraction (`PanelOptionsEditorBuilder`). |

### 3.2 Declarative Config-Field Schema Approach

Define a small schema DSL:

```typescript
type ConfigFieldDefinition<TConfig> = {
  key: keyof TConfig & string;
  label: string;
  type: 'text' | 'number' | 'boolean' | 'select' | 'color';
  options?: string[];           // for 'select'
  defaultValue?: unknown;
  optional?: boolean;
  validate?: (value: unknown) => string | null; // error message or null
};
```

Then a generic `<ConfigPanel>` renders the fields by iterating the schema:

```typescript
export function ConfigPanel<C extends WidgetConfig>({
  config,
  fields,
  onChange,
}: {
  config: C;
  fields: ConfigFieldDefinition<C>[];
  onChange: (updated: C) => void;
}) {
  return (
    <div className="config-panel">
      {fields.map((field) => (
        <ConfigField
          key={field.key}
          field={field}
          value={config[field.key]}
          onChange={(val) => onChange({ ...config, [field.key]: val })}
        />
      ))}
    </div>
  );
}
```

**Use this when**: widget configs are simple data (strings, numbers, enums, booleans) with minimal cross-field validation.

### 3.3 Per-Type Config Panel (Grafana's Pattern)

Grafana uses a separate `PanelEditor` component per panel type. Each plugin exports an editor alongside the panel component. The framework passes typed `options` and `onOptionsChange`:

```typescript
// From Grafana's PanelPlugin source:
// https://github.com/grafana/grafana/blob/main/packages/grafana-data/src/panel/PanelPlugin.ts

export interface PanelEditorProps<T = any> {
  options: T;
  onOptionsChange: (options: T, callback?: () => void) => void;
  data?: PanelData;
}

// Registration uses a builder:
export const plugin = new PanelPlugin<ShapePanelOptions>(ShapePanel)
  .setPanelOptions(builder => {
    builder
      .addSelect({
        id: 'shape',
        name: 'Shape',
        settings: {
          options: [
            { value: 'circle', label: 'Circle' },
            { value: 'square', label: 'Square' },
          ],
        },
      })
      .addNumberInput({
        id: 'borderWidth',
        name: 'Border width',
        settings: { min: 1, max: 5 },
      });
  });
```

**Use this when**: config panels are complex — custom layout, conditional fields, cross-field validation, or integration with other systems (e.g., data preview).

### 3.4 Hybrid: Builder + Data-Driven Loop

Grafana's `PanelOptionsEditorBuilder` is a good medium: you still *declare* fields in a data-driven way, but each field type is a React component registered in an editor registry. This avoids building a schema DSL from scratch while keeping the render loop generic.

```typescript
// Simplified builder pattern:
class ConfigBuilder<C> {
  private fields: ConfigFieldDefinition<C>[] = [];

  addText(key: keyof C & string, label: string, opts?: { defaultValue?: string }) {
    this.fields.push({ key, label, type: 'text', defaultValue: opts?.defaultValue });
    return this;
  }

  addNumber(key: keyof C & string, label: string, opts?: { min?: number; max?: number }) {
    this.fields.push({ key, label, type: 'number', ...opts });
    return this;
  }

  addSelect(key: keyof C & string, label: string, options: string[]) {
    this.fields.push({ key, label, type: 'select', options });
    return this;
  }

  build(): ConfigFieldDefinition<C>[] {
    return this.fields;
  }
}

// Usage in a widget registration:
const gaugeFields = new ConfigBuilder<GaugeConfig>()
  .addNumber('min', 'Minimum')
  .addNumber('max', 'Maximum')
  .addText('unit', 'Unit', { defaultValue: '%' })
  .addNumber('threshold', 'Threshold')
  .build();
```

---

## 4. Zod Integration for Runtime Validation of Persisted Config

### 4.1 Discriminated Union Schema

Zod v4+ provides `z.discriminatedUnion()` which is more performant and gives clearer error messages than `z.union()`:

```typescript
import { z } from 'zod';

const gaugeConfigSchema = z.object({
  type: z.literal('gauge'),
  min: z.number().min(0).default(0),
  max: z.number().min(0).default(100),
  threshold: z.number().optional(),
  unit: z.string().default('%'),
});

const chartConfigSchema = z.object({
  type: z.literal('chart'),
  chartType: z.enum(['bar', 'line', 'pie']),
  xField: z.string().min(1),
  yField: z.string().min(1),
  stacked: z.boolean().default(false),
});

const tableConfigSchema = z.object({
  type: z.literal('table'),
  columns: z.array(z.string()).default([]),
  pageSize: z.number().int().positive().default(20),
  sortable: z.boolean().default(true),
});

// Combined with discriminated union for efficiency:
export const widgetConfigSchema = z.discriminatedUnion('type', [
  gaugeConfigSchema,
  chartConfigSchema,
  tableConfigSchema,
]);

// Inferred type matches the WidgetConfig union:
export type WidgetConfig = z.infer<typeof widgetConfigSchema>;
//    ^ = { type: 'gauge'; min: number; max: number; ... }
//      | { type: 'chart'; chartType: 'bar' | 'line' | 'pie'; ... }
//      | { type: 'table'; columns: string[]; pageSize: number; ... }
```

**Source**: [Zod docs - discriminatedUnion](https://zod.dev/api?id=discriminated-unions) — "If your data has a known 'discriminator' field, `z.discriminatedUnion()` is more efficient (and more explicit) than normal unions."

### 4.2 Zod + Registry Defaults

Ensure the registry's `defaultConfig` conforms to the Zod schema:

```typescript
const registry = {
  gauge: {
    label: 'Gauge',
    component: GaugeWidget,
    defaultConfig: gaugeConfigSchema.parse({ type: 'gauge' }),  // validates at init
    defaultSize: { w: 2, h: 2 },
  },
} satisfies WidgetRegistryMap;

// On load from persistence:
function loadWidgetConfig(raw: unknown): WidgetConfig {
  const result = widgetConfigSchema.safeParse(raw);
  if (!result.success) {
    // Log error, fall back to default config from registry
    const type = (raw as any)?.type;
    const fallback = type && registry[type as WidgetType]
      ? registry[type as WidgetType].defaultConfig
      : registry.gauge.defaultConfig;
    return fallback;
  }
  return result.data;
}
```

### 4.3 Config-Field Zod Schemas for Validation

Each `ConfigFieldDefinition` can carry a Zod schema for per-field validation:

```typescript
type ConfigFieldDefinition<TConfig> = {
  key: keyof TConfig & string;
  label: string;
  type: 'text' | 'number' | 'boolean' | 'select';
  schema: z.ZodType<any>;  // e.g., z.number().min(0).max(100)
  options?: string[];
};

// Then in the generic ConfigPanel:
function ConfigField<T>({ field, value, onChange }: {
  field: ConfigFieldDefinition<any>;
  value: T;
  onChange: (val: T) => void;
}) {
  const result = field.schema.safeParse(value);
  const error = !result.success ? result.error.issues[0]?.message : null;

  return (
    <div>
      <label>{field.label}</label>
      {/* render input based on field.type */}
      {error && <span className="error">{error}</span>}
    </div>
  );
}
```

---

## 5. Real-World Open-Source Examples

### 5.1 Grafana Panel Plugins

**Code**: [grafana/grafana - packages/grafana-data/src/panel/PanelPlugin.ts](https://github.com/grafana/grafana/blob/main/packages/grafana-data/src/panel/PanelPlugin.ts)

**Pattern**: Class-based plugin with `setPanelOptions(builder)` for declarative config, separate `PanelEditorProps<T>` component per type. Uses a `Registry<T>` generic class for component registration:

```typescript
// From Grafana's Registry class:
// https://github.com/grafana/grafana/blob/main/packages/grafana-data/src/utils/Registry.ts

export class Registry<T extends RegistryItem> {
  private ordered: T[] = [];
  private byId = new Map<string, T>();

  register(ext: T) {
    if (this.byId.has(ext.id)) { throw new Error('Duplicate Key:' + ext.id); }
    this.byId.set(ext.id, ext);
    this.ordered.push(ext);
  }

  get(id: string): T {
    const v = this.getIfExists(id);
    if (!v) { throw new Error(`"${id}" not found in: ${this.list().map(v => v.id)}`); }
    return v;
  }

  list(): T[] { /* ... */ }
}
```

**Takeaway**: Builder pattern for option declaration; generic `Registry` class for loose coupling; per-type editor components for full flexibility.

### 5.2 NocoDB Dashboard SDK

**Code**: [nocodb/nocodb - packages/nocodb-sdk/src/lib/dashboard/index.ts](https://github.com/nocodb/nocodb/blob/develop/packages/nocodb-sdk/src/lib/dashboard/index.ts)

**Pattern**: Enum-based `WidgetTypes`, per-type config interfaces (`GaugeWidgetConfig`, `ChartWidgetConfig<C>`), and a generic conditional `WidgetType<T>`:

```typescript
// Discriminated union at the widget level:
export interface GaugeWidgetType extends CommonWidgetType {
  type: WidgetTypes.GAUGE;
  config: GaugeWidgetConfig;
}

export type WidgetType<T extends WidgetTypes = WidgetTypes> =
  T extends WidgetTypes.CHART   ? ChartWidgetType
  : T extends WidgetTypes.GAUGE  ? GaugeWidgetType
  : T extends WidgetTypes.TEXT   ? TextWidgetType
  // ...
  : never;
```

**Chart configs** themselves use a nested discriminated union on `chartType`:

```typescript
export type ChartWidgetConfig<T extends ChartTypes = ChartTypes> =
  T extends ChartTypes.PIE    ? PieChartConfig
  : T extends ChartTypes.BAR   ? BarChartConfig
  : T extends ChartTypes.LINE  ? LineChartConfig
  // ...etc
  : never;
```

**Takeaway**: Two-level discriminated union (widget type → chart sub-type) maps cleanly to a registry. The conditional type pattern `X extends Y ? A : B` ensures type narrowing propagates through generics.

### 5.3 Microsoft Azure Data Studio Widget Registry

**Code**: [microsoft/azuredatastudio - src/sql/platform/dashboard/browser/widgetRegistry.ts](https://github.com/microsoft/azuredatastudio/blob/main/src/sql/platform/dashboard/browser/widgetRegistry.ts)

**Pattern**: Imperative `IDashboardWidgetRegistry` interface with `registerWidget(id, description, schema, context)`. Uses JSON Schema (`IJSONSchema`) for widget configuration. Good example of integrating with an Angular/DI-based plugin system.

### 5.4 VS Code `ChatAttachmentWidgetRegistry`

**Code**: [microsoft/vscode - chatAttachmentWidgetRegistry.ts](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/chat/browser/attachments/chatAttachmentWidgetRegistry.ts)

**Pattern**: Interface-based registry service with `registerFactory(kind, factoryFn)`. Key insight: factories are registered by a string `kind` discriminant, and the registry exposes `getFactory(kind)` which returns a union of possible factories.

### 5.5 react-grid-layout Dashboard Patterns

**Code**: [react-grid-layout examples](https://github.com/react-grid-layout/react-grid-layout)

While RGL itself is untyped about widget *content*, the common pattern in RGL-based dashboards is:

```typescript
interface DashboardItem {
  i: string;          // widget instance ID
  x: number; y: number; w: number; h: number;
  widgetType: WidgetType;   // discriminant for the registry
  config: WidgetConfig;     // the discriminated union, narrowed by widgetType
}
```

RGL manages position; the application uses `widgetType` to dispatch to the registry.

**Source**: [AntStack - Building Customizable Dashboard Widgets Using React Grid Layout](https://www.antstack.com/blog/building-customizable-dashboard-widgets-using-react-grid-layout) (2026)

---

## 6. Summary of Recommendations

| Concern | Recommendation |
|---------|---------------|
| **Config type safety** | Discriminated union with `type` literal discriminant. |
| **Registry exhaustiveness** | Mapped type `{ [K in WidgetType]: ... }` + `satisfies` operator. |
| **Dispatch without `as any`** | Map `config.type` directly to registry entry — the mapped type guarantees the pair. |
| **Exhaustiveness checking** | `assertNever(value: never)` in default switch branch. |
| **Runtime validation** | Zod `z.discriminatedUnion('type', [...])` — generates TS types via `z.infer`. |
| **Config panel approach** | Start with data-driven `configFields` schema for simple configs; graduate to per-type components for complex panels (Grafana model). |
| **Persisted config** | Parse with `schema.safeParse(raw)`, fall back to `registry[type].defaultConfig`. |
| **Nested discriminated unions** | Use conditional types `X extends Y ? A : B` to propagate narrowing through generics (as NocoDB does for chart sub-types). |

### Key Anti-Patterns to Avoid

- ❌ `as any` casts in the renderer or config panel — they indicate the types are not aligned
- ❌ Optional fields (`data?: T; error?: string`) instead of discriminated union — creates impossible states
- ❌ Type annotation on the registry literal (`: WidgetRegistryMap`) — widens and loses literal types; use `satisfies`
- ❌ Single giant union with 50+ variants — keep focused per domain (dashboard widgets, chart sub-types, etc.)
- ❌ Relying on compile-time types alone without runtime validation — Zod bridges the gap for persisted/API data

---

## References

1. **Grafana PanelPlugin source**: [github.com/grafana/grafana - PanelPlugin.ts](https://github.com/grafana/grafana/blob/main/packages/grafana-data/src/panel/PanelPlugin.ts)
2. **Grafana Registry class**: [github.com/grafana/grafana - Registry.ts](https://github.com/grafana/grafana/blob/main/packages/grafana-data/src/utils/Registry.ts)
3. **NocoDB Dashboard SDK**: [github.com/nocodb/nocodb - dashboard/index.ts](https://github.com/nocodb/nocodb/blob/develop/packages/nocodb-sdk/src/lib/dashboard/index.ts)
4. **NocoDB Chart Config**: [github.com/nocodb/nocodb - charts.ts](https://github.com/nocodb/nocodb/blob/develop/packages/nocodb-sdk/src/lib/dashboard/charts.ts)
5. **Azure Data Studio Widget Registry**: [github.com/microsoft/azuredatastudio - widgetRegistry.ts](https://github.com/microsoft/azuredatastudio/blob/main/src/sql/platform/dashboard/browser/widgetRegistry.ts)
6. **VS Code `assertNever`**: [github.com/microsoft/vscode - assert.js](https://github.com/microsoft/vscode/blob/main/src/vs/base/common/assert.js)
7. **Zod discriminatedUnion docs**: [zod.dev/api](https://zod.dev/api?id=discriminated-unions)
8. **TypeScript handbook - Discriminated Unions**: [typescriptlang.org](https://www.typescriptlang.org/docs/handbook/2/narrowing.html#discriminated-unions)
9. **TypeScript `satisfies` operator**: [Medium - Patterns You'll Actually Use](https://medium.com/@sparknp1/typescript-satisfies-patterns-you-ll-actually-use-a4d58fea19a9) (Nov 2025)
10. **Stanza - Discriminated Unions Guide**: [stanza.dev](https://www.stanza.dev/concepts/typescript-discriminated-unions) (Feb 2026)
11. **AntStack - Customizable Dashboard Widgets Using RGL**: [antstack.com](https://www.antstack.com/blog/building-customizable-dashboard-widgets-using-react-grid-layout) (Jan 2026)
12. **Steve Kinney - Discriminated Unions in React+TypeScript**: [stevekinney.com](https://stevekinney.com/courses/react-typescript/typescript-discriminated-unions)
