'use client';

import { assertNever } from '@/lib/assert-never';
import type {
  WidgetConfig,
  SensorGraphWidgetConfig,
  GaugeWidgetConfig,
  NumericDisplayWidgetConfig,
  DataTableWidgetConfig,
  AlertIndicatorWidgetConfig,
} from '@controlai-web/shared-types';

import { PlaceholderWidget } from './widgets/placeholder-widget';
import GaugeWidget from './widgets/gauge-widget';
import NumericDisplayWidget from './widgets/numeric-display-widget';
import SensorGraphWidget from './widgets/sensor-graph-widget';
import DataTableWidget from './widgets/data-table-widget';
import AlertIndicatorWidget from './widgets/alert-indicator-widget';
import MapWidget from './widgets/map-widget';

/** Minimal widget shape the renderer requires from the dashboard store. */
export interface RendererWidget {
  id: string;
  type: WidgetConfig['type'];
  title: string;
  config: WidgetConfig;
}

interface WidgetRendererProps {
  widget: RendererWidget;
  orgId: string;
  /** The Site id (a.k.a. siteGroupId). */
  siteId: string;
  isEditing: boolean;
  onOpenSettings: () => void;
}

/** Returns true when a widget has no meaningful data bindings / rules configured. */
function isUnconfigured(config: WidgetConfig): boolean {
  switch (config.type) {
    case 'sensor-graph':
      return (config as SensorGraphWidgetConfig).bindings.length === 0;
    case 'gauge':
      return (config as GaugeWidgetConfig).bindings.length === 0;
    case 'numeric-display':
      return (config as NumericDisplayWidgetConfig).bindings.length === 0;
    case 'data-table':
      return (config as DataTableWidgetConfig).bindings.length === 0;
    case 'map':
      // Map is always "configured" — it has a default center + zoom.
      return false;
    case 'alert-indicator':
      return (config as AlertIndicatorWidgetConfig).rules.length === 0;
    default:
      return assertNever(config);
  }
}

/**
 * Dispatches a widget to its concrete implementation component.
 *
 * - Each `case` narrows `widget.config` to the exact discriminated variant
 *   without any `as any` cast.
 * - Falls back to `PlaceholderWidget` for unconfigured widgets.
 * - The `default` branch calls `assertNever` — adding a 7th WidgetType without
 *   handling it here will be a compile-time error.
 */
export function WidgetRenderer({
  widget,
  orgId,
  siteId,
  isEditing,
  onOpenSettings,
}: WidgetRendererProps) {
  const { config } = widget;
  const sharedProps = { orgId, siteId, isEditing, onOpenSettings };

  if (isUnconfigured(config)) {
    return (
      <PlaceholderWidget
        config={config}
        {...sharedProps}
      />
    );
  }

  switch (config.type) {
    case 'sensor-graph':
      return <SensorGraphWidget config={config} {...sharedProps} />;
    case 'gauge':
      return <GaugeWidget config={config} {...sharedProps} />;
    case 'numeric-display':
      return <NumericDisplayWidget config={config} {...sharedProps} />;
    case 'data-table':
      return <DataTableWidget config={config} {...sharedProps} />;
    case 'map':
      return <MapWidget config={config} {...sharedProps} />;
    case 'alert-indicator':
      return <AlertIndicatorWidget config={config} {...sharedProps} />;
    default:
      return assertNever(config);
  }
}

export default WidgetRenderer;
