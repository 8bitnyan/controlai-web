import { describe, it, expect } from 'vitest';
import {
  WIDGET_DEFINITIONS,
  widgetConfigSchema,
  safeParseWidgetConfig,
  type WidgetType,
  type GaugeWidgetConfig,
  type SensorGraphWidgetConfig,
  type AlertIndicatorWidgetConfig,
} from '../dashboard';

const ALL_WIDGET_TYPES: WidgetType[] = [
  'sensor-graph',
  'gauge',
  'numeric-display',
  'data-table',
  'map',
  'alert-indicator',
];

describe('WIDGET_DEFINITIONS registry exhaustiveness', () => {
  it('has an entry for every WidgetType member', () => {
    const registryKeys = Object.keys(WIDGET_DEFINITIONS) as WidgetType[];
    expect(registryKeys.sort()).toEqual([...ALL_WIDGET_TYPES].sort());
  });

  it('registry key count equals the WidgetType union member count (6)', () => {
    expect(Object.keys(WIDGET_DEFINITIONS)).toHaveLength(6);
  });

  it('every entry has a non-empty label, description, and icon', () => {
    for (const type of ALL_WIDGET_TYPES) {
      const def = WIDGET_DEFINITIONS[type];
      expect(def.label.length).toBeGreaterThan(0);
      expect(def.description.length).toBeGreaterThan(0);
      expect(def.icon.length).toBeGreaterThan(0);
    }
  });

  it('every entry defaultConfig.type matches its registry key', () => {
    for (const type of ALL_WIDGET_TYPES) {
      expect(WIDGET_DEFINITIONS[type].defaultConfig.type).toBe(type);
    }
  });

  it('every entry has sensible defaultSize and minSize', () => {
    for (const type of ALL_WIDGET_TYPES) {
      const { defaultSize, minSize } = WIDGET_DEFINITIONS[type];
      expect(defaultSize.w).toBeGreaterThanOrEqual(minSize.w);
      expect(defaultSize.h).toBeGreaterThanOrEqual(minSize.h);
    }
  });
});

describe('widgetConfigSchema — valid input', () => {
  it('parses a valid gauge config', () => {
    const input = {
      type: 'gauge',
      title: 'My Gauge',
      refreshInterval: 5,
      bindings: [{ deviceKey: 'dev-1', metric: 'temperature' }],
      min: 0,
      max: 100,
    };
    const result = widgetConfigSchema.safeParse(input);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.type).toBe('gauge');
    }
  });

  it('parses a valid sensor-graph config', () => {
    const input = {
      type: 'sensor-graph',
      title: 'Temp over time',
      refreshInterval: 10,
      bindings: [
        { deviceKey: 'dev-1', metric: 'temp' },
        { deviceKey: 'dev-2', metric: 'humidity' },
      ],
    };
    const result = widgetConfigSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it('parses a valid alert-indicator config', () => {
    const input = {
      type: 'alert-indicator',
      title: 'Alerts',
      refreshInterval: 5,
      rules: [
        {
          deviceKey: 'dev-1',
          metric: 'temperature',
          operator: '>',
          threshold: 80,
          severity: 'critical',
        },
      ],
    };
    const result = widgetConfigSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it('rejects missing required field', () => {
    const input = { type: 'gauge', title: 'No refreshInterval' };
    const result = widgetConfigSchema.safeParse(input);
    expect(result.success).toBe(false);
  });

  it('rejects unknown type', () => {
    const input = { type: 'unknown-widget', title: 'x', refreshInterval: 5 };
    const result = widgetConfigSchema.safeParse(input);
    expect(result.success).toBe(false);
  });
});

describe('safeParseWidgetConfig — fallback on malformed input', () => {
  it('returns registry defaultConfig for gauge when input is null', () => {
    const result = safeParseWidgetConfig(null, 'gauge');
    expect(result).toEqual(WIDGET_DEFINITIONS['gauge'].defaultConfig);
  });

  it('returns registry defaultConfig for sensor-graph when input is empty object', () => {
    const result = safeParseWidgetConfig({}, 'sensor-graph');
    expect(result).toEqual(WIDGET_DEFINITIONS['sensor-graph'].defaultConfig);
  });

  it('returns registry defaultConfig for alert-indicator when input has wrong type', () => {
    const result = safeParseWidgetConfig({ type: 'gauge', title: 'x', refreshInterval: 1, bindings: [], min: 0, max: 10 }, 'alert-indicator');
    // type mismatch — gauge config passed but alert-indicator requested
    expect(result).toEqual(WIDGET_DEFINITIONS['alert-indicator'].defaultConfig);
  });

  it('returns parsed config for a valid gauge input', () => {
    const validGauge: GaugeWidgetConfig = {
      type: 'gauge',
      title: 'Pressure',
      refreshInterval: 5,
      bindings: [{ deviceKey: 'dev-1', metric: 'pressure' }],
      min: 0,
      max: 200,
    };
    const result = safeParseWidgetConfig(validGauge, 'gauge');
    expect(result).toEqual(validGauge);
  });

  it('returns parsed config for a valid sensor-graph input', () => {
    const validGraph: SensorGraphWidgetConfig = {
      type: 'sensor-graph',
      title: 'Temperatures',
      refreshInterval: 10,
      bindings: [{ deviceKey: 'dev-1', metric: 'temp' }],
    };
    const result = safeParseWidgetConfig(validGraph, 'sensor-graph');
    expect(result).toEqual(validGraph);
  });

  it('returns parsed config for a valid alert-indicator input', () => {
    const validAlert: AlertIndicatorWidgetConfig = {
      type: 'alert-indicator',
      title: 'Critical Alerts',
      refreshInterval: 5,
      rules: [
        { deviceKey: 'dev-1', metric: 'temp', operator: '>=', threshold: 90, severity: 'high' },
        { deviceKey: 'dev-2', metric: 'voltage', operator: '<', threshold: 10, severity: 'medium' },
      ],
    };
    const result = safeParseWidgetConfig(validAlert, 'alert-indicator');
    expect(result).toEqual(validAlert);
  });
});
