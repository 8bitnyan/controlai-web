import type { LucideIcon } from 'lucide-react';
import { LineChart, Gauge, Hash, Table, Map, AlertTriangle } from 'lucide-react';
import { WIDGET_DEFINITIONS } from '@controlai-web/shared-types';
import type { WidgetType, WidgetConfig } from '@controlai-web/shared-types';
import type { ComponentType } from 'react';
import type { WidgetComponentProps } from './widget-types';

// Re-export for convenience so callers import from one place.
export { WIDGET_DEFINITIONS };
export type { WidgetComponentProps };

/**
 * Maps the string icon key stored in WIDGET_DEFINITIONS to the actual Lucide component.
 * Extend this map when new WidgetTypes are added.
 */
const ICON_MAP: Record<string, LucideIcon> = {
  LineChart,
  Gauge,
  Hash,
  Table,
  Map,
  AlertTriangle,
};

/** Runtime entry per widget type: React component + resolved lucide icon. */
export interface WidgetRegistryEntry {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  component: ComponentType<WidgetComponentProps<any>>;
  icon: LucideIcon;
}

// Lazy imports — these files are owned by parallel Batch 4 coders.
// Each sibling exports a named function AND a default export (standardised contract).
import GaugeWidget from './widgets/gauge-widget';
import NumericDisplayWidget from './widgets/numeric-display-widget';
import SensorGraphWidget from './widgets/sensor-graph-widget';
import DataTableWidget from './widgets/data-table-widget';
import AlertIndicatorWidget from './widgets/alert-indicator-widget';
import MapWidget from './widgets/map-widget';

/**
 * Exhaustive registry — compile error if a WidgetType is missing.
 */
export const WIDGET_REGISTRY: { [K in WidgetType]: WidgetRegistryEntry } = {
  'sensor-graph': {
    component: SensorGraphWidget,
    icon: resolveIcon('sensor-graph'),
  },
  gauge: {
    component: GaugeWidget,
    icon: resolveIcon('gauge'),
  },
  'numeric-display': {
    component: NumericDisplayWidget,
    icon: resolveIcon('numeric-display'),
  },
  'data-table': {
    component: DataTableWidget,
    icon: resolveIcon('data-table'),
  },
  map: {
    component: MapWidget,
    icon: resolveIcon('map'),
  },
  'alert-indicator': {
    component: AlertIndicatorWidget,
    icon: resolveIcon('alert-indicator'),
  },
};

/** Resolves the string icon key from WIDGET_DEFINITIONS to a Lucide component. */
function resolveIcon(type: WidgetType): LucideIcon {
  const iconKey = WIDGET_DEFINITIONS[type].icon;
  const icon = ICON_MAP[iconKey];
  if (!icon) {
    throw new Error(`No Lucide icon registered for key "${iconKey}" (widget type "${type}")`);
  }
  return icon;
}

/** Convenience helper — resolves an icon without going through the full registry. */
export function getWidgetIcon(type: WidgetType): LucideIcon {
  return resolveIcon(type);
}

/**
 * Returns the WidgetDefinition metadata (label, description, defaultConfig, sizes)
 * for a given type. Delegates to shared-types WIDGET_DEFINITIONS.
 */
export function getWidgetDefinition<K extends WidgetType>(type: K) {
  return WIDGET_DEFINITIONS[type];
}

/**
 * Typed helper that narrows the config to the variant matching `type`.
 * Use this when you have a runtime `WidgetConfig` and want the narrowed type
 * without casting.
 */
export function narrowConfig<K extends WidgetType>(
  type: K,
  config: WidgetConfig,
): Extract<WidgetConfig, { type: K }> {
  if (config.type !== type) {
    throw new Error(`Config type mismatch: expected "${type}", got "${config.type}"`);
  }
  return config as Extract<WidgetConfig, { type: K }>;
}
