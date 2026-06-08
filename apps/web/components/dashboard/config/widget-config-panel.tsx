'use client';

import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetFooter,
} from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { trpc } from '@/lib/trpc/client';
import { assertNever } from '@/lib/assert-never';
import type {
  WidgetConfig,
  WidgetBinding,
  AlertRule,
  AlertOperator,
  AlertSeverity,
  SensorGraphWidgetConfig,
  GaugeWidgetConfig,
  NumericDisplayWidgetConfig,
  DataTableWidgetConfig,
  MapWidgetConfig,
  AlertIndicatorWidgetConfig,
} from '@controlai-web/shared-types';
import { cn } from '@/lib/utils';

// ─── Public prop contract ──────────────────────────────────────────────────────

export interface WidgetConfigPanelProps {
  /** The widget being configured. When null the sheet is hidden. */
  widget: { id: string; config: WidgetConfig } | null;
  orgId: string;
  siteGroupId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called on every field change; Coder P wires this → store.updateWidgetConfig. */
  onChange: (widgetId: string, nextConfig: WidgetConfig) => void;
}

// ─── Internal helpers ──────────────────────────────────────────────────────────

const OPERATORS: { value: AlertOperator; label: string }[] = [
  { value: '>', label: '>' },
  { value: '>=', label: '>=' },
  { value: '<', label: '<' },
  { value: '<=', label: '<=' },
  { value: '==', label: '==' },
  { value: '!=', label: '!=' },
];

const SEVERITIES: { value: AlertSeverity; label: string }[] = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mt-4 mb-2">
      {children}
    </p>
  );
}

function FieldRow({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex flex-col gap-1.5', className)}>{children}</div>;
}

// ─── Device dropdown ───────────────────────────────────────────────────────────

interface DeviceDropdownProps {
  orgId: string;
  siteGroupId: string;
  value: string;
  onChange: (deviceKey: string) => void;
  placeholder?: string;
}

function DeviceDropdown({ orgId, siteGroupId, value, onChange, placeholder = 'Select device…' }: DeviceDropdownProps) {
  const { data, isLoading } = trpc.device.list.useQuery({ orgId, siteGroupId });
  // Cast to a flat shape to break TypeScript instantiation-depth limit on deep Prisma types.
  // Same pattern used in apps/web/components/tsdb/tsdb-viewer.tsx.
  const deviceKeys = React.useMemo<string[]>(() => {
    const rows = (data ?? []) as Array<{ deviceKey: string }>;
    return rows.map((d) => d.deviceKey);
  }, [data]);

  return (
    <Select value={value} onValueChange={onChange} disabled={isLoading}>
      <SelectTrigger className="h-9 text-sm">
        <SelectValue placeholder={isLoading ? 'Loading…' : placeholder} />
      </SelectTrigger>
      <SelectContent>
        {deviceKeys.map((key) => (
          <SelectItem key={key} value={key}>
            {key}
          </SelectItem>
        ))}
        {deviceKeys.length === 0 && !isLoading && (
          <SelectItem value="" disabled>
            No devices found
          </SelectItem>
        )}
      </SelectContent>
    </Select>
  );
}

// ─── Multi-binding editor ──────────────────────────────────────────────────────

interface BindingListEditorProps {
  orgId: string;
  siteGroupId: string;
  bindings: WidgetBinding[];
  onChange: (bindings: WidgetBinding[]) => void;
  maxBindings?: number;
}

function BindingListEditor({ orgId, siteGroupId, bindings, onChange, maxBindings }: BindingListEditorProps) {
  function updateBinding(index: number, patch: Partial<WidgetBinding>) {
    const next = bindings.map((b, i) => (i === index ? { ...b, ...patch } : b));
    onChange(next);
  }

  function removeBinding(index: number) {
    onChange(bindings.filter((_, i) => i !== index));
  }

  function addBinding() {
    onChange([...bindings, { deviceKey: '', metric: '' }]);
  }

  const canAdd = maxBindings === undefined || bindings.length < maxBindings;

  return (
    <div className="flex flex-col gap-2">
      {bindings.map((b, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-center">
          <DeviceDropdown
            orgId={orgId}
            siteGroupId={siteGroupId}
            value={b.deviceKey}
            onChange={(deviceKey) => updateBinding(i, { deviceKey })}
          />
          <Input
            className="h-9 text-sm"
            placeholder="Metric name"
            value={b.metric}
            onChange={(e) => updateBinding(i, { metric: e.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 shrink-0 hover:text-destructive"
            onClick={() => removeBinding(i)}
            aria-label="Remove binding"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      {canAdd && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-1 border-dashed w-full justify-center gap-1.5 text-muted-foreground hover:text-foreground"
          onClick={addBinding}
        >
          <Plus className="h-3.5 w-3.5" />
          Add Binding
        </Button>
      )}
    </div>
  );
}

// ─── Alert rule editor ─────────────────────────────────────────────────────────

interface AlertRuleEditorProps {
  orgId: string;
  siteGroupId: string;
  rules: AlertRule[];
  onChange: (rules: AlertRule[]) => void;
}

function AlertRuleEditor({ orgId, siteGroupId, rules, onChange }: AlertRuleEditorProps) {
  function updateRule(index: number, patch: Partial<AlertRule>) {
    onChange(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  function removeRule(index: number) {
    onChange(rules.filter((_, i) => i !== index));
  }

  function addRule() {
    const newRule: AlertRule = {
      deviceKey: '',
      metric: '',
      operator: '>',
      threshold: 0,
      severity: 'medium',
    };
    onChange([...rules, newRule]);
  }

  return (
    <div className="flex flex-col gap-3">
      {rules.map((rule, i) => (
        <div key={i} className="rounded-md border border-border p-2.5 flex flex-col gap-2">
          <div className="grid grid-cols-[1fr_auto] gap-1.5 items-center">
            <DeviceDropdown
              orgId={orgId}
              siteGroupId={siteGroupId}
              value={rule.deviceKey}
              onChange={(deviceKey) => updateRule(i, { deviceKey })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 hover:text-destructive"
              onClick={() => removeRule(i)}
              aria-label="Remove rule"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
          <Input
            className="h-9 text-sm"
            placeholder="Metric name"
            value={rule.metric}
            onChange={(e) => updateRule(i, { metric: e.target.value })}
          />
          <div className="grid grid-cols-[auto_1fr] gap-1.5">
            <Select value={rule.operator} onValueChange={(v) => updateRule(i, { operator: v as AlertOperator })}>
              <SelectTrigger className="h-9 w-20 text-sm font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OPERATORS.map((op) => (
                  <SelectItem key={op.value} value={op.value}>
                    {op.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="number"
              className="h-9 text-sm"
              placeholder="Threshold"
              value={rule.threshold}
              onChange={(e) => updateRule(i, { threshold: Number(e.target.value) })}
            />
          </div>
          <Select value={rule.severity} onValueChange={(v) => updateRule(i, { severity: v as AlertSeverity })}>
            <SelectTrigger className="h-9 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SEVERITIES.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="border-dashed w-full justify-center gap-1.5 text-muted-foreground hover:text-foreground"
        onClick={addRule}
      >
        <Plus className="h-3.5 w-3.5" />
        Add Rule
      </Button>
    </div>
  );
}

// ─── Per-type field sections ───────────────────────────────────────────────────

interface TypeFieldsProps {
  orgId: string;
  siteGroupId: string;
  config: WidgetConfig;
  onChange: (next: WidgetConfig) => void;
}

function TypeFields({ orgId, siteGroupId, config, onChange }: TypeFieldsProps) {
  switch (config.type) {
    case 'sensor-graph': {
      const c = config as SensorGraphWidgetConfig;
      return (
        <>
          <SectionLabel>Data Bindings</SectionLabel>
          <BindingListEditor
            orgId={orgId}
            siteGroupId={siteGroupId}
            bindings={c.bindings}
            onChange={(bindings) => onChange({ ...c, bindings })}
          />
        </>
      );
    }

    case 'data-table': {
      const c = config as DataTableWidgetConfig;
      return (
        <>
          <SectionLabel>Data Bindings</SectionLabel>
          <BindingListEditor
            orgId={orgId}
            siteGroupId={siteGroupId}
            bindings={c.bindings}
            onChange={(bindings) => onChange({ ...c, bindings })}
          />
          <SectionLabel>Display</SectionLabel>
          <FieldRow>
            <Label htmlFor="pageSize">Rows per page</Label>
            <Input
              id="pageSize"
              type="number"
              min={1}
              max={200}
              className="h-9 text-sm"
              value={c.pageSize}
              onChange={(e) => onChange({ ...c, pageSize: Math.max(1, Number(e.target.value)) })}
            />
          </FieldRow>
        </>
      );
    }

    case 'gauge': {
      const c = config as GaugeWidgetConfig;
      return (
        <>
          <SectionLabel>Data Binding</SectionLabel>
          <BindingListEditor
            orgId={orgId}
            siteGroupId={siteGroupId}
            bindings={c.bindings}
            onChange={(bindings) => onChange({ ...c, bindings })}
            maxBindings={1}
          />
          <SectionLabel>Range</SectionLabel>
          <div className="grid grid-cols-2 gap-2">
            <FieldRow>
              <Label htmlFor="gaugeMin">Min</Label>
              <Input
                id="gaugeMin"
                type="number"
                className="h-9 text-sm"
                value={c.min}
                onChange={(e) => onChange({ ...c, min: Number(e.target.value) })}
              />
            </FieldRow>
            <FieldRow>
              <Label htmlFor="gaugeMax">Max</Label>
              <Input
                id="gaugeMax"
                type="number"
                className="h-9 text-sm"
                value={c.max}
                onChange={(e) => onChange({ ...c, max: Number(e.target.value) })}
              />
            </FieldRow>
          </div>
        </>
      );
    }

    case 'numeric-display': {
      const c = config as NumericDisplayWidgetConfig;
      return (
        <>
          <SectionLabel>Data Binding</SectionLabel>
          <BindingListEditor
            orgId={orgId}
            siteGroupId={siteGroupId}
            bindings={c.bindings}
            onChange={(bindings) => onChange({ ...c, bindings })}
            maxBindings={1}
          />
          <SectionLabel>Display</SectionLabel>
          <FieldRow>
            <Label htmlFor="unit">Unit label</Label>
            <Input
              id="unit"
              className="h-9 text-sm"
              placeholder="e.g. °C, rpm, %"
              value={c.unit}
              onChange={(e) => onChange({ ...c, unit: e.target.value })}
            />
          </FieldRow>
        </>
      );
    }

    case 'alert-indicator': {
      const c = config as AlertIndicatorWidgetConfig;
      return (
        <>
          <SectionLabel>Alert Rules</SectionLabel>
          <AlertRuleEditor
            orgId={orgId}
            siteGroupId={siteGroupId}
            rules={c.rules}
            onChange={(rules) => onChange({ ...c, rules })}
          />
        </>
      );
    }

    case 'map': {
      const c = config as MapWidgetConfig;
      return (
        <>
          <SectionLabel>Map Center</SectionLabel>
          <div className="grid grid-cols-2 gap-2">
            <FieldRow>
              <Label htmlFor="mapLat">Latitude</Label>
              <Input
                id="mapLat"
                type="number"
                step="any"
                className="h-9 text-sm"
                value={c.center.lat}
                onChange={(e) =>
                  onChange({ ...c, center: { ...c.center, lat: Number(e.target.value) } })
                }
              />
            </FieldRow>
            <FieldRow>
              <Label htmlFor="mapLng">Longitude</Label>
              <Input
                id="mapLng"
                type="number"
                step="any"
                className="h-9 text-sm"
                value={c.center.lng}
                onChange={(e) =>
                  onChange({ ...c, center: { ...c.center, lng: Number(e.target.value) } })
                }
              />
            </FieldRow>
          </div>
          <FieldRow className="mt-2">
            <Label htmlFor="mapZoom">Zoom level</Label>
            <Input
              id="mapZoom"
              type="number"
              min={0}
              max={22}
              className="h-9 text-sm"
              value={c.zoom}
              onChange={(e) =>
                onChange({ ...c, zoom: Math.min(22, Math.max(0, Number(e.target.value))) })
              }
            />
          </FieldRow>
        </>
      );
    }

    default:
      return assertNever(config);
  }
}

// ─── Refresh interval options ─────────────────────────────────────────────────

const REFRESH_OPTIONS: { value: number; label: string }[] = [
  { value: 1, label: '1 second' },
  { value: 5, label: '5 seconds' },
  { value: 10, label: '10 seconds' },
  { value: 30, label: '30 seconds' },
  { value: 60, label: '1 minute' },
  { value: 300, label: '5 minutes' },
];

// ─── Main panel ────────────────────────────────────────────────────────────────

export function WidgetConfigPanel({
  widget,
  orgId,
  siteGroupId,
  open,
  onOpenChange,
  onChange,
}: WidgetConfigPanelProps) {
  // Local draft mirrors the widget config; re-syncs when the widget changes.
  const [draft, setDraft] = React.useState<WidgetConfig | null>(widget?.config ?? null);

  React.useEffect(() => {
    if (widget) setDraft(widget.config);
  }, [widget]);

  function handleChange(next: WidgetConfig) {
    setDraft(next);
    if (widget) onChange(widget.id, next);
  }

  if (!draft) return null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-[360px] sm:max-w-[400px] overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Configure Widget</SheetTitle>
          <SheetDescription>
            Adjust the widget settings. Changes are saved automatically.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 flex flex-col gap-3">
          {/* ── Common fields ── */}
          <SectionLabel>General</SectionLabel>

          <FieldRow>
            <Label htmlFor="widgetTitle">Widget title</Label>
            <Input
              id="widgetTitle"
              className="h-9 text-sm"
              placeholder="Widget title"
              value={draft.title}
              onChange={(e) => handleChange({ ...draft, title: e.target.value })}
            />
          </FieldRow>

          <FieldRow>
            <Label htmlFor="refreshInterval">Refresh interval</Label>
            <Select
              value={String(draft.refreshInterval)}
              onValueChange={(v) => handleChange({ ...draft, refreshInterval: Number(v) })}
            >
              <SelectTrigger id="refreshInterval" className="h-9 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REFRESH_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={String(opt.value)}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FieldRow>

          {/* ── Per-type fields ── */}
          <TypeFields
            orgId={orgId}
            siteGroupId={siteGroupId}
            config={draft}
            onChange={handleChange}
          />
        </div>

        <SheetFooter className="mt-6">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Done
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export default WidgetConfigPanel;
