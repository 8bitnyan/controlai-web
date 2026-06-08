import type { WidgetConfig } from '@controlai-web/shared-types';

/**
 * Prop contract every widget component must satisfy.
 * The generic `C` is the narrowed config variant for the widget (e.g. GaugeWidgetConfig).
 * Defaults to the base union so the registry can hold a heterogeneous component map.
 */
export interface WidgetComponentProps<C extends WidgetConfig = WidgetConfig> {
  /** Already narrowed to the widget's config variant. */
  config: C;
  orgId: string;
  /** The Site id (a.k.a. siteGroupId) — passed through to useWidgetData. */
  siteId: string;
  isEditing: boolean;
  onOpenSettings: () => void;
}
