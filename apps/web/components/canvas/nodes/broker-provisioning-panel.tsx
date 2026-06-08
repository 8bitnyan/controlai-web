'use client';

/**
 * BrokerProvisioningPanel — Canvas broker node provisioning panel.
 *
 * Renders inside a Dialog opened from BrokerNode. Handles:
 *  • Module catalog (provisioning.modules.list, filtered to mqtt/*)
 *  • Module-driven config form (EMQX form with full schema; generic fallback for others)
 *  • Provision action → provisioning.broker.provision (with canvasNodeId + projectId)
 *  • Lifecycle controls: Start / Stop / Deprovision (with confirmation for Deprovision)
 *  • Status + health readout via provisioning.broker.status / healthCheck
 *  • Status polling while PROVISIONING / DEPROVISIONING
 *
 * DOES NOT invoke apply / synthesizePlan / daemon. Parallel layer only.
 */

import React, { useState, useEffect, useCallback } from 'react';
import * as Icons from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { trpc } from '@/lib/trpc/client';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type ProvisionStatus =
  | 'PROVISIONING'
  | 'RUNNING'
  | 'STOPPED'
  | 'UPDATING'
  | 'DEPROVISIONING'
  | 'DELETED'
  | 'FAILED';

type ProvisionedBroker = {
  id: string;
  orgId: string;
  projectId: string;
  moduleId: string;
  env: string;
  status: ProvisionStatus;
  canvasNodeId: string | null;
  endpointHost: string | null;
  mqttPort: number | null;
  mqttsPort: number | null;
  provisionProgress: unknown;
  createdAt: Date | string;
  updatedAt: Date | string;
};

// ---------------------------------------------------------------------------
// Status badge helpers
// ---------------------------------------------------------------------------

const STATUS_CONFIG: Record<
  ProvisionStatus,
  { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline'; pulse?: boolean }
> = {
  PROVISIONING: { label: 'Provisioning…', variant: 'secondary', pulse: true },
  RUNNING: { label: 'Running', variant: 'default', pulse: false },
  STOPPED: { label: 'Stopped', variant: 'outline', pulse: false },
  UPDATING: { label: 'Updating…', variant: 'secondary', pulse: true },
  DEPROVISIONING: { label: 'Deprovisioning…', variant: 'secondary', pulse: true },
  DELETED: { label: 'Deleted', variant: 'destructive', pulse: false },
  FAILED: { label: 'Failed', variant: 'destructive', pulse: false },
};

function ProvisionStatusBadge({ status }: { status: ProvisionStatus }) {
  const cfg = STATUS_CONFIG[status] ?? { label: status, variant: 'outline' as const };
  return (
    <Badge
      variant={cfg.variant}
      className={cn(
        'gap-1 text-xs',
        status === 'RUNNING' && 'bg-green-600 hover:bg-green-600',
        status === 'STOPPED' && 'text-muted-foreground',
      )}
    >
      {cfg.pulse && (
        <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" aria-hidden="true" />
      )}
      {cfg.label}
    </Badge>
  );
}

// ---------------------------------------------------------------------------
// EMQX config form
// ---------------------------------------------------------------------------

interface EmqxFormValues {
  imageTag: string;
  tlsEnabled: boolean;
  serverCert: string;
  serverKey: string;
  caCert: string;
  cpu: string;
  memory: string;
  throughputTier: 'LOW' | 'MID' | 'HIGH' | '';
}

const EMQX_DEFAULTS: EmqxFormValues = {
  imageTag: '5.10',
  tlsEnabled: true,
  serverCert: '',
  serverKey: '',
  caCert: '',
  cpu: '512',
  memory: '1024',
  throughputTier: 'LOW',
};

interface EmqxFormProps {
  values: EmqxFormValues;
  onChange: (values: EmqxFormValues) => void;
  disabled?: boolean;
}

function EmqxConfigForm({ values, onChange, disabled }: EmqxFormProps) {
  const set = <K extends keyof EmqxFormValues>(k: K, v: EmqxFormValues[K]) =>
    onChange({ ...values, [k]: v });

  return (
    <div className="space-y-4">
      {/* Image tag + throughput */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="emqx-image-tag" className="text-xs">
            Image tag
          </Label>
          <Input
            id="emqx-image-tag"
            value={values.imageTag}
            onChange={(e) => set('imageTag', e.target.value)}
            placeholder="5.10"
            className="h-8 text-xs font-mono"
            disabled={disabled}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="emqx-throughput" className="text-xs">
            Throughput tier
          </Label>
          <Select
            value={values.throughputTier || undefined}
            onValueChange={(v) => set('throughputTier', v as EmqxFormValues['throughputTier'])}
            disabled={disabled}
          >
            <SelectTrigger id="emqx-throughput" className="h-8 text-xs">
              <SelectValue placeholder="Select…" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="LOW">LOW (512 CPU / 1 GB)</SelectItem>
              <SelectItem value="MID">MID (1024 CPU / 2 GB)</SelectItem>
              <SelectItem value="HIGH">HIGH (2048 CPU / 4 GB)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* CPU + Memory (manual override) */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="emqx-cpu" className="text-xs">
            CPU units
          </Label>
          <Input
            id="emqx-cpu"
            value={values.cpu}
            onChange={(e) => set('cpu', e.target.value)}
            placeholder="512"
            className="h-8 text-xs font-mono"
            disabled={disabled}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="emqx-memory" className="text-xs">
            Memory (MiB)
          </Label>
          <Input
            id="emqx-memory"
            value={values.memory}
            onChange={(e) => set('memory', e.target.value)}
            placeholder="1024"
            className="h-8 text-xs font-mono"
            disabled={disabled}
          />
        </div>
      </div>

      {/* TLS toggle */}
      <div className="flex items-center justify-between rounded border px-3 py-2 bg-muted/20">
        <div>
          <Label htmlFor="emqx-tls" className="text-xs font-medium">
            TLS / mTLS
          </Label>
          <p className="text-[10px] text-muted-foreground">
            Enable MQTTS listener on port 8883
          </p>
        </div>
        <Switch
          id="emqx-tls"
          checked={values.tlsEnabled}
          onCheckedChange={(v) => set('tlsEnabled', v)}
          disabled={disabled}
        />
      </div>

      {/* TLS cert fields — shown when tlsEnabled */}
      {values.tlsEnabled && (
        <div className="space-y-3 rounded border bg-muted/10 p-3">
          <div className="space-y-1.5">
            <Label htmlFor="emqx-server-cert" className="text-xs">
              Server certificate (PEM)
            </Label>
            <Textarea
              id="emqx-server-cert"
              value={values.serverCert}
              onChange={(e) => set('serverCert', e.target.value)}
              placeholder="-----BEGIN CERTIFICATE-----"
              className="h-20 resize-none font-mono text-[10px]"
              disabled={disabled}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="emqx-server-key" className="text-xs">
              Private key (PEM)
            </Label>
            <Textarea
              id="emqx-server-key"
              value={values.serverKey}
              onChange={(e) => set('serverKey', e.target.value)}
              placeholder="-----BEGIN PRIVATE KEY-----"
              className="h-20 resize-none font-mono text-[10px]"
              disabled={disabled}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="emqx-ca-cert" className="text-xs">
              CA certificate (PEM) — optional, enables mTLS
            </Label>
            <Textarea
              id="emqx-ca-cert"
              value={values.caCert}
              onChange={(e) => set('caCert', e.target.value)}
              placeholder="-----BEGIN CERTIFICATE-----"
              className="h-16 resize-none font-mono text-[10px]"
              disabled={disabled}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Generic schema-driven form (fallback for non-EMQX modules)
// ---------------------------------------------------------------------------

interface GenericFormProps {
  schema: Record<string, unknown>;
  values: Record<string, unknown>;
  onChange: (v: Record<string, unknown>) => void;
  disabled?: boolean;
}

/** Infer a primitive field type from a JSON-Schema-like descriptor. */
function inferFieldType(
  fieldSchema: unknown,
): 'boolean' | 'number' | 'string' {
  if (!fieldSchema || typeof fieldSchema !== 'object') return 'string';
  const s = fieldSchema as Record<string, unknown>;
  if (s.type === 'boolean') return 'boolean';
  if (s.type === 'number' || s.type === 'integer') return 'number';
  // Zod-style: check _def.typeName
  const def = s._def as Record<string, unknown> | undefined;
  if (def?.typeName === 'ZodBoolean') return 'boolean';
  if (def?.typeName === 'ZodNumber') return 'number';
  return 'string';
}

function GenericConfigForm({ schema, values, onChange, disabled }: GenericFormProps) {
  const shape = (schema as { shape?: Record<string, unknown> })?.shape ?? {};
  const keys = Object.keys(shape);
  if (keys.length === 0) {
    return <p className="text-xs text-muted-foreground">이 모듈에는 추가 설정이 없습니다.</p>;
  }
  return (
    <div className="space-y-3">
      {keys.map((k) => {
        const fieldType = inferFieldType(shape[k]);
        return (
          <div key={k} className="space-y-1.5">
            <Label htmlFor={`generic-${k}`} className="text-xs">
              {k}
              <span className="ml-1 text-[10px] text-muted-foreground">({fieldType})</span>
            </Label>
            {fieldType === 'boolean' ? (
              <Switch
                id={`generic-${k}`}
                checked={Boolean(values[k])}
                onCheckedChange={(v) => onChange({ ...values, [k]: v })}
                disabled={disabled}
              />
            ) : (
              <Input
                id={`generic-${k}`}
                type={fieldType === 'number' ? 'number' : 'text'}
                value={String(values[k] ?? '')}
                onChange={(e) =>
                  onChange({
                    ...values,
                    [k]: fieldType === 'number' ? Number(e.target.value) : e.target.value,
                  })
                }
                className="h-8 text-xs"
                disabled={disabled}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Progress log
// ---------------------------------------------------------------------------

type ProgressLog = {
  stage?: string;
  percent?: number;
  log?: Array<{ ts: string; message: string }>;
};

function ProvisionProgressPanel({ progress }: { progress: ProgressLog }) {
  const logs = progress.log ?? [];
  return (
    <div className="rounded border bg-muted/10 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium">{progress.stage ?? 'Provisioning'}</span>
        {progress.percent != null && (
          <span className="text-xs text-muted-foreground">{progress.percent}%</span>
        )}
      </div>
      {progress.percent != null && (
        <div className="h-1.5 rounded-full bg-muted overflow-hidden">
          <div
            className="h-full rounded-full bg-blue-500 transition-all duration-300"
            style={{ width: `${Math.min(100, progress.percent)}%` }}
          />
        </div>
      )}
      {logs.length > 0 && (
        <details className="rounded border p-1.5">
          <summary className="cursor-pointer text-[10px] text-muted-foreground">
            프로비저닝 로그 보기 ({logs.length}줄)
          </summary>
          <pre className="mt-1 max-h-32 overflow-auto font-mono text-[10px] leading-relaxed">
            {logs.map((l) => `${l.ts} ${l.message}`).join('\n')}
          </pre>
        </details>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Health check indicator
// ---------------------------------------------------------------------------

interface HealthIndicatorProps {
  orgId: string;
  projectId: string;
  provisionedBrokerId: string;
  /** Only enabled when the broker status is RUNNING */
  enabled: boolean;
}

/**
 * Polls `provisioning.broker.healthCheck` every 30 s when the broker is RUNNING.
 * Shows a green dot + latency on success, red dot on failure, and a spinner while
 * the initial check is in-flight. This gives the operator real-time liveness
 * confirmation without requiring a full page refresh.
 */
function HealthIndicator({ orgId, projectId, provisionedBrokerId, enabled }: HealthIndicatorProps) {
  const { data: health, isLoading, isError } = trpc.provisioning.broker.healthCheck.useQuery(
    { orgId, projectId, provisionedBrokerId },
    {
      enabled,
      refetchInterval: enabled ? 30_000 : false,
      retry: 1,
    },
  );

  if (!enabled) return null;

  if (isLoading) {
    return (
      <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
        <Icons.Loader2 className="h-2.5 w-2.5 animate-spin" />
        Checking health…
      </span>
    );
  }

  if (isError || !health?.healthy) {
    return (
      <span className="flex items-center gap-1 text-[10px] text-red-600" title="Health check failed">
        <span className="h-1.5 w-1.5 rounded-full bg-red-500 flex-shrink-0" aria-hidden="true" />
        Unhealthy
      </span>
    );
  }

  return (
    <span
      className="flex items-center gap-1 text-[10px] text-green-700"
      title={health.latencyMs != null ? `Latency: ${health.latencyMs}ms` : 'Health check passed'}
    >
      <Icons.CheckCircle className="h-2.5 w-2.5 text-green-600 flex-shrink-0" aria-hidden="true" />
      Healthy
      {health.latencyMs != null && (
        <span className="text-muted-foreground">{health.latencyMs}ms</span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Endpoint details section
// ---------------------------------------------------------------------------

interface EndpointDetailsProps {
  broker: ProvisionedBroker;
  orgId: string;
  projectId: string;
}

function EndpointDetails({ broker, orgId, projectId }: EndpointDetailsProps) {
  if (!broker.endpointHost) return null;
  return (
    <div className="rounded border bg-card px-3 py-2 space-y-1.5">
      <div className="flex items-center justify-between">
        <h4 className="text-[10px] font-semibold uppercase text-muted-foreground">Endpoint</h4>
        <HealthIndicator
          orgId={orgId}
          projectId={projectId}
          provisionedBrokerId={broker.id}
          enabled={broker.status === 'RUNNING'}
        />
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        <span className="text-muted-foreground">Host</span>
        <span className="font-mono truncate">{broker.endpointHost}</span>
        {broker.mqttPort != null && (
          <>
            <span className="text-muted-foreground">MQTT</span>
            <span className="font-mono">{broker.mqttPort}</span>
          </>
        )}
        {broker.mqttsPort != null && (
          <>
            <span className="text-muted-foreground">MQTTS</span>
            <span className="font-mono">{broker.mqttsPort}</span>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main panel
// ---------------------------------------------------------------------------

export interface BrokerProvisioningPanelProps {
  open: boolean;
  onClose: () => void;
  orgId: string;
  projectId: string;
  canvasNodeId: string;
  /** Called after successful provision so the parent can refresh its broker query. */
  onProvisioned?: () => void;
}

export function BrokerProvisioningPanel({
  open,
  onClose,
  orgId,
  projectId,
  canvasNodeId,
  onProvisioned,
}: BrokerProvisioningPanelProps) {
  const utils = trpc.useUtils();

  // ── Module catalog ──────────────────────────────────────────────────────────
  // Fetches the provisioning module registry (new layer). Only mqtt/* modules
  // are shown so that device/ingest/storage modules don't appear in the broker
  // node's selector. The list is driven by the server — new modules appear here
  // without any node code changes.
  const { data: allModules = [] } = trpc.provisioning.modules.list.useQuery(
    { orgId },
    { enabled: open },
  );
  const mqttModules = allModules.filter((m) => m.category === 'mqtt');

  // ── Bound broker ───────────────────────────────────────────────────────────
  // Uses the NEW provisioning layer (provisioning.broker.list), NOT the legacy
  // trpc.broker.list query. The legacy query feeds the apply/daemon "Provisioned"
  // badge visible on the canvas node; this query drives the provisioning panel
  // status, lifecycle controls, and progress readout. Both can coexist during
  // the strangler migration — they are independent data sources.
  const {
    data: brokers = [],
    refetch: refetchBrokers,
  } = trpc.provisioning.broker.list.useQuery(
    { orgId, projectId, canvasNodeId },
    { enabled: open && Boolean(projectId) },
  );
  // Soft 1:1 — newest non-deleted active broker wins
  const boundBroker = (brokers as ProvisionedBroker[]).find(
    (b) => b.status !== 'DELETED',
  ) ?? null;

  // ── Status polling while transitioning ─────────────────────────────────────
  const isTransitioning =
    boundBroker?.status === 'PROVISIONING' ||
    boundBroker?.status === 'UPDATING' ||
    boundBroker?.status === 'DEPROVISIONING';

  useEffect(() => {
    if (!isTransitioning || !open) return;
    const interval = setInterval(() => {
      void refetchBrokers();
    }, 4000);
    return () => clearInterval(interval);
  }, [isTransitioning, open, refetchBrokers]);

  // ── Module selection + form state ──────────────────────────────────────────
  const [selectedModuleId, setSelectedModuleId] = useState('mqtt/emqx');
  const [env, setEnv] = useState<'prod' | 'staging' | 'dev'>('prod');
  const [subdomain, setSubdomain] = useState('');
  const [emqxValues, setEmqxValues] = useState<EmqxFormValues>(EMQX_DEFAULTS);
  const [genericValues, setGenericValues] = useState<Record<string, unknown>>({});
  const [formErrors, setFormErrors] = useState<string | null>(null);
  const [confirmDeprovision, setConfirmDeprovision] = useState(false);

  // Derive default subdomain from projectId + canvasNodeId
  useEffect(() => {
    if (!subdomain && projectId && canvasNodeId) {
      const slug = `${projectId.slice(0, 8)}-${canvasNodeId.slice(0, 8)}`.toLowerCase().replace(/[^a-z0-9-]/g, '-');
      setSubdomain(slug);
    }
  }, [projectId, canvasNodeId, subdomain]);

  // ── Mutations ──────────────────────────────────────────────────────────────

  const provisionMut = trpc.provisioning.broker.provision.useMutation({
    onSuccess: () => {
      toast.success('브로커 프로비저닝이 시작되었습니다.', {
        description: '프로비저닝이 완료되면 상태가 RUNNING으로 변경됩니다.',
      });
      void refetchBrokers();
      onProvisioned?.();
    },
    onError: (err) => {
      toast.error('프로비저닝 실패', { description: err.message });
    },
  });

  const startMut = trpc.provisioning.broker.start.useMutation({
    onSuccess: () => {
      toast.success('브로커가 시작되었습니다.');
      void refetchBrokers();
    },
    onError: (err) => toast.error('시작 실패', { description: err.message }),
  });

  const stopMut = trpc.provisioning.broker.stop.useMutation({
    onSuccess: () => {
      toast.success('브로커가 중지되었습니다.');
      void refetchBrokers();
    },
    onError: (err) => toast.error('중지 실패', { description: err.message }),
  });

  const deprovisionMut = trpc.provisioning.broker.deprovision.useMutation({
    onSuccess: () => {
      toast.success('브로커가 제거되었습니다.');
      void refetchBrokers();
      void utils.provisioning.broker.list.invalidate({ orgId, projectId });
    },
    onError: (err) => toast.error('제거 실패', { description: err.message }),
  });

  // ── Provision handler ──────────────────────────────────────────────────────

  const handleProvision = useCallback(() => {
    setFormErrors(null);

    if (!subdomain.trim()) {
      setFormErrors('서브도메인을 입력하세요.');
      return;
    }

    let config: Record<string, unknown>;
    if (selectedModuleId === 'mqtt/emqx') {
      config = {
        imageTag: emqxValues.imageTag || '5.10',
        tlsEnabled: emqxValues.tlsEnabled,
        ...(emqxValues.tlsEnabled && emqxValues.serverCert
          ? { serverCert: emqxValues.serverCert }
          : {}),
        ...(emqxValues.tlsEnabled && emqxValues.serverKey
          ? { serverKey: emqxValues.serverKey }
          : {}),
        ...(emqxValues.tlsEnabled && emqxValues.caCert ? { caCert: emqxValues.caCert } : {}),
        ...(emqxValues.throughputTier ? { throughputTier: emqxValues.throughputTier } : {}),
        cpu: emqxValues.cpu || '512',
        memory: emqxValues.memory || '1024',
      };
    } else {
      config = genericValues;
    }

    provisionMut.mutate({
      orgId,
      projectId,
      moduleId: selectedModuleId,
      env,
      subdomain: subdomain.trim(),
      config,
      canvasNodeId,
    });
  }, [
    orgId,
    projectId,
    selectedModuleId,
    env,
    subdomain,
    emqxValues,
    genericValues,
    canvasNodeId,
    provisionMut,
  ]);

  const handleLifecycle = useCallback(
    (action: 'start' | 'stop' | 'deprovision') => {
      if (!boundBroker) return;
      const ref = { orgId, projectId, provisionedBrokerId: boundBroker.id };
      if (action === 'start') startMut.mutate(ref);
      else if (action === 'stop') stopMut.mutate(ref);
      else setConfirmDeprovision(true);
    },
    [boundBroker, orgId, projectId, startMut, stopMut],
  );

  const isLifecyclePending =
    startMut.isPending || stopMut.isPending || deprovisionMut.isPending;

  const selectedModule = mqttModules.find((m) => m.id === selectedModuleId) ?? mqttModules[0];

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-[520px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Icons.Server className="h-4 w-4" />
              브로커 프로비저닝
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              캔버스 노드에 실제 MQTT 브로커를 프로비저닝하고 관리합니다.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-1">

            {/* ── Bound broker status ─────────────────────────────────────── */}
            {boundBroker ? (
              <div className="space-y-3">

                {/* Status header */}
                <div className="flex items-center justify-between rounded border bg-card px-3 py-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium">{boundBroker.moduleId}</span>
                      <ProvisionStatusBadge status={boundBroker.status} />
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground">
                      {boundBroker.id.slice(0, 12)}…
                    </div>
                  </div>
                  <div className="text-[10px] text-muted-foreground capitalize">
                    {boundBroker.env}
                  </div>
                </div>

                {/* Provisioning progress */}
                {boundBroker.provisionProgress && (
                  <ProvisionProgressPanel
                    progress={boundBroker.provisionProgress as ProgressLog}
                  />
                )}

                {/* Endpoint + health check indicator */}
                <EndpointDetails broker={boundBroker} orgId={orgId} projectId={projectId} />

                <Separator />

                {/* Lifecycle controls */}
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase text-muted-foreground">
                    Lifecycle controls
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 text-xs"
                      disabled={
                        isLifecyclePending ||
                        isTransitioning ||
                        boundBroker.status === 'RUNNING' ||
                        boundBroker.status === 'DELETED'
                      }
                      onClick={() => handleLifecycle('start')}
                      data-testid="broker-start-button"
                    >
                      {startMut.isPending ? (
                        <Icons.Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Icons.Play className="h-3 w-3 text-green-600" />
                      )}
                      Start
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 text-xs"
                      disabled={
                        isLifecyclePending ||
                        isTransitioning ||
                        boundBroker.status !== 'RUNNING'
                      }
                      onClick={() => handleLifecycle('stop')}
                      data-testid="broker-stop-button"
                    >
                      {stopMut.isPending ? (
                        <Icons.Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Icons.Square className="h-3 w-3 text-amber-600" />
                      )}
                      Stop
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      className="h-8 gap-1.5 text-xs ml-auto"
                      disabled={
                        isLifecyclePending ||
                        isTransitioning ||
                        boundBroker.status === 'DELETED'
                      }
                      onClick={() => handleLifecycle('deprovision')}
                      data-testid="broker-deprovision-button"
                    >
                      {deprovisionMut.isPending ? (
                        <Icons.Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Icons.Trash2 className="h-3 w-3" />
                      )}
                      Deprovision
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              /* ── Provision form (no broker yet) ────────────────────────── */
              <div className="space-y-4">

                {/* Module selector */}
                <div className="space-y-1.5">
                  <Label htmlFor="module-select" className="text-xs font-medium">
                    모듈
                  </Label>
                  {mqttModules.length === 0 ? (
                    <p className="text-xs text-muted-foreground">등록된 MQTT 모듈이 없습니다.</p>
                  ) : (
                    <Select value={selectedModuleId} onValueChange={setSelectedModuleId}>
                      <SelectTrigger id="module-select" className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {mqttModules.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            <span className="font-mono text-xs">{m.id}</span>
                            {' — '}
                            <span className="text-xs text-muted-foreground">{m.displayName}</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                {/* Env selector */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="env-select" className="text-xs font-medium">
                      환경 (Env)
                    </Label>
                    <Select
                      value={env}
                      onValueChange={(v) => setEnv(v as typeof env)}
                    >
                      <SelectTrigger id="env-select" className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="prod">prod</SelectItem>
                        <SelectItem value="staging">staging</SelectItem>
                        <SelectItem value="dev">dev</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Subdomain */}
                  <div className="space-y-1.5">
                    <Label htmlFor="subdomain-input" className="text-xs font-medium">
                      서브도메인
                    </Label>
                    <Input
                      id="subdomain-input"
                      value={subdomain}
                      onChange={(e) => setSubdomain(e.target.value)}
                      placeholder="my-broker-prod"
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </div>

                <Separator />

                {/* Module config form */}
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-muted-foreground uppercase">
                    모듈 설정 — {selectedModuleId}
                  </h4>
                  {selectedModuleId === 'mqtt/emqx' ? (
                    <EmqxConfigForm
                      values={emqxValues}
                      onChange={setEmqxValues}
                      disabled={provisionMut.isPending}
                    />
                  ) : selectedModule ? (
                    <GenericConfigForm
                      schema={selectedModule.configSchema as Record<string, unknown>}
                      values={genericValues}
                      onChange={setGenericValues}
                      disabled={provisionMut.isPending}
                    />
                  ) : null}
                </div>

                {/* Form errors */}
                {formErrors && (
                  <div className="rounded border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                    {formErrors}
                  </div>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={onClose} className="h-8 text-xs">
              닫기
            </Button>
            {!boundBroker && (
              <Button
                onClick={handleProvision}
                disabled={provisionMut.isPending || mqttModules.length === 0}
                className="h-8 gap-1.5 text-xs"
                data-testid="broker-provision-button"
              >
                {provisionMut.isPending ? (
                  <Icons.Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Icons.Zap className="h-3 w-3" />
                )}
                프로비저닝 시작
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Deprovision confirmation ──────────────────────────────────────── */}
      <AlertDialog open={confirmDeprovision} onOpenChange={setConfirmDeprovision}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>브로커를 제거하시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                {boundBroker?.endpointHost && (
                  <div className="rounded border bg-muted/30 px-3 py-2 font-mono text-xs text-foreground">
                    {boundBroker.endpointHost}
                  </div>
                )}
                <p>
                  이 작업은 되돌릴 수 없습니다. 프로비저닝된 브로커와 관련된 모든 AWS 리소스(ECS
                  서비스, NLB 타겟 그룹, TLS 시크릿)가 영구적으로 삭제됩니다.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                setConfirmDeprovision(false);
                if (boundBroker) {
                  deprovisionMut.mutate({
                    orgId,
                    projectId,
                    provisionedBrokerId: boundBroker.id,
                  });
                }
              }}
            >
              제거
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
