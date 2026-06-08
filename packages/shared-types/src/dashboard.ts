import { z } from 'zod';

// ─── Widget type union ─────────────────────────────────────────────────────────

export type WidgetType =
  | 'sensor-graph'
  | 'gauge'
  | 'numeric-display'
  | 'data-table'
  | 'map'
  | 'alert-indicator';

// ─── Shared config base ────────────────────────────────────────────────────────

export interface WidgetConfigBase {
  title: string;
  refreshInterval: number; // seconds
}

// ─── Binding shape (shared by data-bound widget types) ─────────────────────────

export interface WidgetBinding {
  deviceKey: string;
  metric: string;
}

// ─── Alert rule shape ──────────────────────────────────────────────────────────

export type AlertOperator = '>' | '>=' | '<' | '<=' | '==' | '!=';
export type AlertSeverity = 'critical' | 'high' | 'medium' | 'low';

export interface AlertRule {
  deviceKey: string;
  metric: string;
  operator: AlertOperator;
  threshold: number;
  severity: AlertSeverity;
}

// ─── Per-type config variants (discriminated union) ────────────────────────────

export interface SensorGraphWidgetConfig extends WidgetConfigBase {
  type: 'sensor-graph';
  /** One series per binding. */
  bindings: WidgetBinding[];
}

export interface GaugeWidgetConfig extends WidgetConfigBase {
  type: 'gauge';
  /** Single binding; consumers read bindings[0]. */
  bindings: WidgetBinding[];
  min: number;
  max: number;
}

export interface NumericDisplayWidgetConfig extends WidgetConfigBase {
  type: 'numeric-display';
  /** Single binding; consumers read bindings[0]. */
  bindings: WidgetBinding[];
  unit: string;
}

export interface DataTableWidgetConfig extends WidgetConfigBase {
  type: 'data-table';
  /** Multiple bindings — one row-stream per binding. */
  bindings: WidgetBinding[];
  pageSize: number;
}

export interface MapWidgetConfig extends WidgetConfigBase {
  type: 'map';
  center: { lat: number; lng: number };
  zoom: number;
}

export interface AlertIndicatorWidgetConfig extends WidgetConfigBase {
  type: 'alert-indicator';
  rules: AlertRule[];
}

/** Discriminated union — discriminant is `type`. */
export type WidgetConfig =
  | SensorGraphWidgetConfig
  | GaugeWidgetConfig
  | NumericDisplayWidgetConfig
  | DataTableWidgetConfig
  | MapWidgetConfig
  | AlertIndicatorWidgetConfig;

// ─── Widget definition shape (registry entry) ─────────────────────────────────

export interface WidgetDefinition<C extends WidgetConfig = WidgetConfig> {
  type: WidgetType;
  label: string;
  description: string;
  /** Lucide icon name string; the runtime React component map lives in apps/web. */
  icon: string;
  defaultSize: { w: number; h: number };
  minSize: { w: number; h: number };
  defaultConfig: C;
}

// ─── Registry (exhaustive mapped type) ────────────────────────────────────────

export const WIDGET_DEFINITIONS: {
  [K in WidgetType]: WidgetDefinition<Extract<WidgetConfig, { type: K }>>;
} = {
  'sensor-graph': {
    type: 'sensor-graph',
    label: 'Sensor Graph',
    description: 'Line/area/bar chart plotting one or more sensor metrics over time.',
    icon: 'LineChart',
    defaultSize: { w: 6, h: 4 },
    minSize: { w: 3, h: 3 },
    defaultConfig: {
      type: 'sensor-graph',
      title: 'Sensor Graph',
      refreshInterval: 5,
      bindings: [],
    },
  },
  gauge: {
    type: 'gauge',
    label: 'Gauge',
    description: 'Circular gauge showing a single live metric value between a min and max.',
    icon: 'Gauge',
    defaultSize: { w: 3, h: 3 },
    minSize: { w: 2, h: 2 },
    defaultConfig: {
      type: 'gauge',
      title: 'Gauge',
      refreshInterval: 5,
      bindings: [],
      min: 0,
      max: 100,
    },
  },
  'numeric-display': {
    type: 'numeric-display',
    label: 'Numeric Display',
    description: 'Large numeric readout with trend indicator and sparkline.',
    icon: 'Hash',
    defaultSize: { w: 3, h: 2 },
    minSize: { w: 2, h: 2 },
    defaultConfig: {
      type: 'numeric-display',
      title: 'Numeric Display',
      refreshInterval: 5,
      bindings: [],
      unit: '',
    },
  },
  'data-table': {
    type: 'data-table',
    label: 'Data Table',
    description: 'Sortable, paginated table of readings across one or more bindings.',
    icon: 'Table',
    defaultSize: { w: 6, h: 4 },
    minSize: { w: 3, h: 3 },
    defaultConfig: {
      type: 'data-table',
      title: 'Data Table',
      refreshInterval: 10,
      bindings: [],
      pageSize: 20,
    },
  },
  map: {
    type: 'map',
    label: 'Map',
    description: 'Geographic map showing site/building locations with device status.',
    icon: 'Map',
    defaultSize: { w: 6, h: 5 },
    minSize: { w: 4, h: 4 },
    defaultConfig: {
      type: 'map',
      title: 'Map',
      refreshInterval: 30,
      center: { lat: 0, lng: 0 },
      zoom: 2,
    },
  },
  'alert-indicator': {
    type: 'alert-indicator',
    label: 'Alert Indicator',
    description: 'Monitors live values against configurable threshold rules and surfaces active breaches.',
    icon: 'AlertTriangle',
    defaultSize: { w: 4, h: 4 },
    minSize: { w: 3, h: 3 },
    defaultConfig: {
      type: 'alert-indicator',
      title: 'Alert Indicator',
      refreshInterval: 5,
      rules: [],
    },
  },
};

// ─── Zod schemas (in lock-step with TS types) ──────────────────────────────────

const widgetBindingSchema = z.object({
  deviceKey: z.string().min(1),
  metric: z.string().min(1),
});

const alertRuleSchema = z.object({
  deviceKey: z.string().min(1),
  metric: z.string().min(1),
  operator: z.enum(['>', '>=', '<', '<=', '==', '!=']),
  threshold: z.number(),
  severity: z.enum(['critical', 'high', 'medium', 'low']),
});

const widgetConfigBaseSchema = {
  title: z.string(),
  refreshInterval: z.number().int().positive(),
};

export const widgetConfigSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('sensor-graph'),
    ...widgetConfigBaseSchema,
    bindings: z.array(widgetBindingSchema),
  }),
  z.object({
    type: z.literal('gauge'),
    ...widgetConfigBaseSchema,
    bindings: z.array(widgetBindingSchema),
    min: z.number(),
    max: z.number(),
  }),
  z.object({
    type: z.literal('numeric-display'),
    ...widgetConfigBaseSchema,
    bindings: z.array(widgetBindingSchema),
    unit: z.string(),
  }),
  z.object({
    type: z.literal('data-table'),
    ...widgetConfigBaseSchema,
    bindings: z.array(widgetBindingSchema),
    pageSize: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('map'),
    ...widgetConfigBaseSchema,
    center: z.object({ lat: z.number(), lng: z.number() }),
    zoom: z.number().int().min(0).max(22),
  }),
  z.object({
    type: z.literal('alert-indicator'),
    ...widgetConfigBaseSchema,
    rules: z.array(alertRuleSchema),
  }),
]);

export type WidgetConfigParsed = z.infer<typeof widgetConfigSchema>;

/**
 * Parses `input` as a `WidgetConfig` for the given `type`.
 * Returns the registry `defaultConfig` when parsing fails, ensuring callers
 * always receive a valid, typed config object.
 */
export function safeParseWidgetConfig(input: unknown, type: WidgetType): WidgetConfig {
  const result = widgetConfigSchema.safeParse(input);
  if (result.success && result.data.type === type) {
    return result.data as WidgetConfig;
  }
  return WIDGET_DEFINITIONS[type].defaultConfig;
}
