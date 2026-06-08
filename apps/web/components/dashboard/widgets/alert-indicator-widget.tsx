'use client';

import React, { useMemo } from 'react';
import { Badge } from '@/components/ui/badge';
import { useLiveTelemetryStore } from '@/stores/live-telemetry-store';
import type { AlertOperator, AlertRule, AlertSeverity } from '@controlai-web/shared-types';
import type { WidgetComponentProps } from '@/components/dashboard/widget-types';
import type { AlertIndicatorWidgetConfig } from '@controlai-web/shared-types';

// ─── Pure rule evaluation logic (exported for unit testing) ───────────────────

/**
 * Evaluates a single threshold rule.
 * Returns `true` when the rule is in breach (i.e. the alert is active).
 */
export function evaluateRule(value: number, operator: AlertOperator, threshold: number): boolean {
  switch (operator) {
    case '>':  return value > threshold;
    case '>=': return value >= threshold;
    case '<':  return value < threshold;
    case '<=': return value <= threshold;
    case '==': return value === threshold;
    case '!=': return value !== threshold;
  }
}

/** Ordered severity ranking — lower index = higher priority in breach list. */
const SEVERITY_ORDER: AlertSeverity[] = ['critical', 'high', 'medium', 'low'];

export interface ActiveBreach {
  rule: AlertRule;
  currentValue: number;
  ts: number;
}

/**
 * Evaluates all rules against a snapshot of live values.
 * Returns only the breaching rules, sorted by severity (critical first).
 */
export function evaluateRules(
  rules: AlertRule[],
  getLatest: (deviceKey: string) => { value: number; ts: number } | undefined,
): ActiveBreach[] {
  const breaches: ActiveBreach[] = [];

  for (const rule of rules) {
    const latest = getLatest(rule.deviceKey);
    if (latest === undefined) continue;
    if (evaluateRule(latest.value, rule.operator, rule.threshold)) {
      breaches.push({ rule, currentValue: latest.value, ts: latest.ts });
    }
  }

  // Sort critical → high → medium → low
  breaches.sort(
    (a, b) =>
      SEVERITY_ORDER.indexOf(a.rule.severity) - SEVERITY_ORDER.indexOf(b.rule.severity),
  );

  return breaches;
}

// ─── Severity badge variant mapping ───────────────────────────────────────────

type BadgeVariant = React.ComponentProps<typeof Badge>['variant'];

const SEVERITY_BADGE_VARIANT: Record<AlertSeverity, BadgeVariant> = {
  critical: 'destructive',
  high:     'destructive',
  medium:   'secondary',
  low:      'outline',
};

/** Label text alongside the badge for softer differentiation within destructive tier. */
const SEVERITY_LABEL: Record<AlertSeverity, string> = {
  critical: 'CRITICAL',
  high:     'HIGH',
  medium:   'MEDIUM',
  low:      'LOW',
};

// ─── Relative time helper ─────────────────────────────────────────────────────

function relativeTime(ts: number): string {
  const diffMs = Date.now() - ts;
  if (diffMs < 60_000)  return `${Math.floor(diffMs / 1_000)}s ago`;
  if (diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)}m ago`;
  return `${Math.floor(diffMs / 3_600_000)}h ago`;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function AlertIndicatorWidget({
  config,
}: WidgetComponentProps<AlertIndicatorWidgetConfig>) {
  const signals = useLiveTelemetryStore((s) => s.signals);

  const getLatest = useMemo(
    () => (deviceKey: string) => signals.get(deviceKey)?.latest,
    [signals],
  );

  const breaches = useMemo(
    () => evaluateRules(config.rules, getLatest),
    [config.rules, getLatest],
  );

  const noRulesConfigured = config.rules.length === 0;

  if (noRulesConfigured) {
    return (
      <div
        className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center"
        data-testid="alert-empty-state"
      >
        <p className="text-sm text-muted-foreground">No alert rules configured.</p>
        <p className="text-xs text-muted-foreground">Add rules in widget settings.</p>
      </div>
    );
  }

  if (breaches.length === 0) {
    return (
      <div
        className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center"
        data-testid="alert-no-breaches"
      >
        <p className="text-sm font-medium text-foreground">All Clear</p>
        <p className="text-xs text-muted-foreground">No active breaches.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto p-2" data-testid="alert-breach-list">
      {breaches.map((breach, idx) => (
        <div
          key={`${breach.rule.deviceKey}-${breach.rule.metric}-${idx}`}
          className="mb-1 flex items-center gap-2 rounded border border-border px-2 py-1.5 text-xs"
          data-testid={`breach-row-${idx}`}
        >
          {/* Severity badge */}
          <Badge
            variant={SEVERITY_BADGE_VARIANT[breach.rule.severity]}
            className={
              breach.rule.severity === 'high'
                ? 'opacity-80'
                : undefined
            }
            data-testid={`breach-severity-${idx}`}
          >
            {SEVERITY_LABEL[breach.rule.severity]}
          </Badge>

          {/* Device key */}
          <span
            className="max-w-[8rem] truncate font-mono text-foreground"
            title={breach.rule.deviceKey}
            data-testid={`breach-device-${idx}`}
          >
            {breach.rule.deviceKey}
          </span>

          {/* Metric */}
          <span
            className="max-w-[6rem] truncate text-muted-foreground"
            title={breach.rule.metric}
            data-testid={`breach-metric-${idx}`}
          >
            {breach.rule.metric}
          </span>

          {/* Current value */}
          <span
            className="ml-auto font-mono text-foreground"
            data-testid={`breach-value-${idx}`}
          >
            {breach.currentValue}
          </span>

          {/* Relative time */}
          <span
            className="text-muted-foreground"
            data-testid={`breach-time-${idx}`}
          >
            {relativeTime(breach.ts)}
          </span>
        </div>
      ))}
    </div>
  );
}

export default AlertIndicatorWidget;
