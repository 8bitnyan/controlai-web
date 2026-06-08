import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { AlertRule } from '@controlai-web/shared-types';
import {
  evaluateRule,
  evaluateRules,
  AlertIndicatorWidget,
} from '../alert-indicator-widget';

// ─── Mocks ────────────────────────────────────────────────────────────────────

// Mock the live telemetry store so tests control exactly which signals are "live".
const mockSignals = new Map<string, { latest: { value: number; ts: number }; series: [] }>();

vi.mock('@/stores/live-telemetry-store', () => ({
  useLiveTelemetryStore: (selector: (s: { signals: typeof mockSignals }) => unknown) =>
    selector({ signals: mockSignals }),
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeConfig(rules: AlertRule[]) {
  return {
    type: 'alert-indicator' as const,
    title: 'Test Alerts',
    refreshInterval: 5,
    rules,
  };
}

function makeRule(
  overrides: Partial<AlertRule> = {},
): AlertRule {
  return {
    deviceKey: 'device-1',
    metric: 'temperature',
    operator: '>',
    threshold: 100,
    severity: 'critical',
    ...overrides,
  };
}

function makeProps(rules: AlertRule[]) {
  return {
    config: makeConfig(rules),
    orgId: 'org-1',
    siteId: 'site-1',
    isEditing: false,
    onOpenSettings: vi.fn(),
  };
}

function setSignal(deviceKey: string, value: number, ts = Date.now()) {
  mockSignals.set(deviceKey, { latest: { value, ts }, series: [] });
}

// ─── evaluateRule — all 6 operators ───────────────────────────────────────────

describe('evaluateRule', () => {
  it('> — true when value is greater', () => {
    expect(evaluateRule(101, '>', 100)).toBe(true);
  });

  it('> — false when value equals threshold', () => {
    expect(evaluateRule(100, '>', 100)).toBe(false);
  });

  it('>= — true when value equals threshold', () => {
    expect(evaluateRule(100, '>=', 100)).toBe(true);
  });

  it('>= — true when value exceeds threshold', () => {
    expect(evaluateRule(101, '>=', 100)).toBe(true);
  });

  it('>= — false when value is less', () => {
    expect(evaluateRule(99, '>=', 100)).toBe(false);
  });

  it('< — true when value is less', () => {
    expect(evaluateRule(99, '<', 100)).toBe(true);
  });

  it('< — false when value equals threshold', () => {
    expect(evaluateRule(100, '<', 100)).toBe(false);
  });

  it('<= — true when value equals threshold', () => {
    expect(evaluateRule(100, '<=', 100)).toBe(true);
  });

  it('<= — true when value is less', () => {
    expect(evaluateRule(99, '<=', 100)).toBe(true);
  });

  it('<= — false when value exceeds threshold', () => {
    expect(evaluateRule(101, '<=', 100)).toBe(false);
  });

  it('== — true when value equals threshold', () => {
    expect(evaluateRule(42, '==', 42)).toBe(true);
  });

  it('== — false when value differs', () => {
    expect(evaluateRule(42, '==', 43)).toBe(false);
  });

  it('!= — true when value differs', () => {
    expect(evaluateRule(42, '!=', 43)).toBe(true);
  });

  it('!= — false when value equals threshold', () => {
    expect(evaluateRule(42, '!=', 42)).toBe(false);
  });
});

// ─── evaluateRules — severity ordering + no-data handling ────────────────────

describe('evaluateRules', () => {
  const now = Date.now();

  it('returns empty array when no rules breach', () => {
    const rules: AlertRule[] = [makeRule({ operator: '>', threshold: 200 })];
    const getLatest = () => ({ value: 50, ts: now });
    expect(evaluateRules(rules, getLatest)).toHaveLength(0);
  });

  it('skips rules for devices with no live data', () => {
    const rules: AlertRule[] = [makeRule()];
    const getLatest = () => undefined;
    expect(evaluateRules(rules, getLatest)).toHaveLength(0);
  });

  it('returns a breach with the current value + ts', () => {
    const rules: AlertRule[] = [makeRule({ operator: '>', threshold: 100 })];
    const getLatest = () => ({ value: 150, ts: now });
    const result = evaluateRules(rules, getLatest);
    expect(result).toHaveLength(1);
    expect(result[0]).toBeDefined();
    expect(result[0]!.currentValue).toBe(150);
    expect(result[0]!.ts).toBe(now);
  });

  it('sorts critical before high before medium before low', () => {
    const rules: AlertRule[] = [
      makeRule({ deviceKey: 'd-low',      severity: 'low',      operator: '>', threshold: 0 }),
      makeRule({ deviceKey: 'd-medium',   severity: 'medium',   operator: '>', threshold: 0 }),
      makeRule({ deviceKey: 'd-critical', severity: 'critical', operator: '>', threshold: 0 }),
      makeRule({ deviceKey: 'd-high',     severity: 'high',     operator: '>', threshold: 0 }),
    ];
    const getLatest = () => ({ value: 1, ts: now });
    const result = evaluateRules(rules, getLatest);
    const severities = result.map((b) => b.rule.severity);
    expect(severities).toEqual(['critical', 'high', 'medium', 'low']);
  });

  it('surfaces all four severity levels correctly', () => {
    const getLatest = () => ({ value: 5, ts: now });
    const rules: AlertRule[] = [
      makeRule({ severity: 'critical', operator: '>', threshold: 0 }),
      makeRule({ severity: 'high',     operator: '>', threshold: 0 }),
      makeRule({ severity: 'medium',   operator: '>', threshold: 0 }),
      makeRule({ severity: 'low',      operator: '>', threshold: 0 }),
    ];
    const breaches = evaluateRules(rules, getLatest);
    const seen = new Set(breaches.map((b) => b.rule.severity));
    expect(seen).toEqual(new Set(['critical', 'high', 'medium', 'low']));
  });
});

// ─── AlertIndicatorWidget — rendering ────────────────────────────────────────

describe('AlertIndicatorWidget', () => {
  beforeEach(() => {
    mockSignals.clear();
  });

  it('shows empty-state when no rules configured', () => {
    render(<AlertIndicatorWidget {...makeProps([])} />);
    expect(screen.getByTestId('alert-empty-state')).toBeInTheDocument();
  });

  it('shows no-breach state when rules exist but none trip', () => {
    setSignal('device-1', 50);
    render(
      <AlertIndicatorWidget
        {...makeProps([makeRule({ operator: '>', threshold: 100 })])}
      />,
    );
    expect(screen.getByTestId('alert-no-breaches')).toBeInTheDocument();
  });

  it('renders breach rows when a rule trips', () => {
    setSignal('device-1', 150);
    render(
      <AlertIndicatorWidget
        {...makeProps([makeRule({ operator: '>', threshold: 100 })])}
      />,
    );
    expect(screen.getByTestId('alert-breach-list')).toBeInTheDocument();
    expect(screen.getByTestId('breach-row-0')).toBeInTheDocument();
  });

  it('shows device key, metric, value in breach row', () => {
    setSignal('sensor-abc', 200);
    const rule = makeRule({
      deviceKey: 'sensor-abc',
      metric: 'pressure',
      operator: '>',
      threshold: 100,
    });
    render(<AlertIndicatorWidget {...makeProps([rule])} />);
    expect(screen.getByTestId('breach-device-0')).toHaveTextContent('sensor-abc');
    expect(screen.getByTestId('breach-metric-0')).toHaveTextContent('pressure');
    expect(screen.getByTestId('breach-value-0')).toHaveTextContent('200');
  });

  it('renders critical severity badge for critical rule', () => {
    setSignal('device-1', 150);
    render(
      <AlertIndicatorWidget
        {...makeProps([makeRule({ severity: 'critical', operator: '>', threshold: 0 })])}
      />,
    );
    expect(screen.getByTestId('breach-severity-0')).toHaveTextContent('CRITICAL');
  });

  it('renders breach rows sorted critical first', () => {
    setSignal('device-low', 1);
    setSignal('device-critical', 1);
    const rules: AlertRule[] = [
      makeRule({ deviceKey: 'device-low',      severity: 'low',      operator: '>', threshold: 0 }),
      makeRule({ deviceKey: 'device-critical', severity: 'critical', operator: '>', threshold: 0 }),
    ];
    render(<AlertIndicatorWidget {...makeProps(rules)} />);
    const rows = screen.getAllByTestId(/^breach-severity-/);
    expect(rows[0]!).toHaveTextContent('CRITICAL');
    expect(rows[1]!).toHaveTextContent('LOW');
  });

  it('skips rules whose device has no live reading', () => {
    // device-1 has no signal in the store
    const rule = makeRule({ deviceKey: 'device-with-no-data', operator: '>', threshold: 0 });
    render(<AlertIndicatorWidget {...makeProps([rule])} />);
    // No breach → should show no-breach state, not the breach list
    expect(screen.getByTestId('alert-no-breaches')).toBeInTheDocument();
  });
});
