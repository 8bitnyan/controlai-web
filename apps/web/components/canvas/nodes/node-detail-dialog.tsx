'use client';

import React, { useEffect, useState } from 'react';
import * as Icons from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { NodeData } from '@controlai-web/shared-types';
import { trpc } from '@/lib/trpc/client';
import { useCanvasStore } from '@/stores/canvas-store';
import { useReprovision } from '@/lib/board-cli/use-reprovision';
import type { ProvisioningState, ProvisioningStep } from '@/lib/board-cli/provisioning-reducer';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';

type RawPort = {
  id: string;
  direction: 'in' | 'out' | 'bidir';
  portType?: string;
  provides?: string[];
  accepts?: string[];
  count?: number;
  maxCount?: number;
};

type Manifest = {
  id: string;
  displayName: string;
  manufacturer?: string;
  model?: string;
  category: string;
  version?: string;
  ports?: RawPort[];
  configSchema?: { fields?: Array<{ name: string; label?: string; type: string }> };
  visual?: { iconRef?: string; accentColor?: string };
};

type Device = { deviceKey: string; realUuid?: string | null; registrationState: string } | null | undefined;

interface Props {
  open: boolean;
  onClose: () => void;
  nodeId: string;
  manifest: Manifest;
  data: NodeData & { config?: Record<string, unknown>; deviceTypeId?: string; deviceTypeVersion?: string; label?: string };
  device: Device;
  identity: string | null;
  onEditConfig: () => void;
  /** Required for Assign/Claim section — pass from canvas context */
  orgId?: string;
  siteGroupId?: string;
  /** Device key for bind mutation — same as device.deviceKey but explicit for clarity */
  deviceKey?: string;
  /** Current canvas position of this node — used as gatewayPosition for createNodesFromPayload */
  nodePosition?: { x: number; y: number };
}

function PortRow({ port }: { port: RawPort }) {
  const count = port.count ?? 1;
  const tags = Array.from(new Set([...(port.provides ?? []), ...(port.accepts ?? [])]));
  return (
    <div className="flex items-start justify-between gap-3 rounded border bg-card px-3 py-2 text-sm">
      <div className="flex-1">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold">{port.id}</span>
          {count > 1 ? <Badge variant="secondary" className="text-[10px]">× {count}</Badge> : null}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {port.portType ?? 'unspecified'} · max {port.maxCount ?? '—'}
        </div>
        {tags.length > 0 ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {tags.map((t) => (
              <Badge key={t} variant="outline" className="text-[10px] font-normal">
                {t}
              </Badge>
            ))}
          </div>
        ) : null}
      </div>
      <Badge className="text-[10px] uppercase">{port.direction}</Badge>
    </div>
  );
}

// ── Reprovision step checklist (same labels as connect-serial-dialog) ──────────
const REPROVISION_STEPS: { id: ProvisioningStep; label: string }[] = [
  { id: 'REQUESTING_PORT', label: '포트 선택' },
  { id: 'OPENING_PORT', label: '포트 열기' },
  { id: 'PROBING', label: '프로브' },
  { id: 'BOOTING_APP', label: '부트로더 boot' },
  { id: 'READING_DEVICE_INFO', label: '보드 정보 읽기' },
  { id: 'SENDING_GROUP_ID', label: 'group_id 전송' },
  { id: 'SENDING_BROKER', label: 'broker 전송' },
  { id: 'SENDING_CERTCA', label: 'CA 인증서 전송' },
  { id: 'SENDING_CERTCLIENT', label: 'Client 인증서 전송' },
  { id: 'SENDING_CERTKEY', label: 'Private Key 전송' },
  { id: 'REBOOTING', label: '리부트' },
];

function ReprovisionChecklist({ state }: { state: ProvisioningState }) {
  return (
    <ul className="space-y-1">
      {REPROVISION_STEPS.map((s) => {
        const done = state.completedSteps.includes(s.id);
        const current = state.step === s.id;
        const failed = state.failure?.step === s.id;
        const icon = failed ? '✗' : done ? '✓' : current ? '◐' : '○';
        return (
          <li key={s.id} className="flex items-center gap-2 text-xs">
            <span className={failed ? 'text-red-600' : done ? 'text-green-600' : current ? 'text-blue-600' : 'text-muted-foreground'}>
              {icon}
            </span>
            <span>{s.label}</span>
            {current && state.chunkProgress ? (
              <span className="text-muted-foreground">({state.chunkProgress.sent}/{state.chunkProgress.total})</span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

// ── Assign/Claim section ───────────────────────────────────────────────────────

type ClaimCandidate = {
  hwid: string;
  source: 'org-discovered' | 'factory-unclaimed';
  firmwareTypeCode?: string;
  lastSeenAt: Date | string | null;
  lastTopic?: string;
  hasPayload: boolean;
  payload?: unknown;
  resolvedDeviceTypeId?: string | null;
};

function relativeTime(value: Date | string | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat('ko', { numeric: 'auto' });
  const abs = Math.abs(diffSec);
  if (abs < 60) return rtf.format(diffSec, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  return rtf.format(Math.round(diffSec / 86400), 'day');
}

interface ClaimSectionProps {
  orgId: string;
  siteGroupId: string;
  deviceKey: string;
  nodePosition: { x: number; y: number };
  onBindSuccess: () => void;
}

function ClaimSection({ orgId, siteGroupId, deviceKey, nodePosition, onBindSuccess }: ClaimSectionProps) {
  const utils = trpc.useUtils();
  const createNodesFromPayload = useCanvasStore((s) => s.createNodesFromPayload);
  const router = useRouter();

  const { state: reprovisionState, start: startReprovision, retry: retryReprovision, cancel: cancelReprovision } = useReprovision({ orgId, siteGroupId });

  // hwid we're waiting to appear as org-discovered after USB reprovision finishes
  const [pendingUsbHwid, setPendingUsbHwid] = useState<string | null>(null);
  const [bindingHwid, setBindingHwid] = useState<string | null>(null);
  const [inferringHwid, setInferringHwid] = useState<string | null>(null);

  const { data: orgs } = trpc.org.list.useQuery();
  const isSystemAdmin = Boolean(orgs?.find((m) => m.orgId === orgId)?.org.isSystemAdmin);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const inferMutation = (trpc.deviceType.inferFromSignal.useMutation as any)() as {
    mutateAsync: (input: { hwid: string; childIdHex?: string }) => Promise<
      | { alreadyExists: true; deviceTypeId: string }
      | { alreadyExists: false; prefill: Record<string, unknown>; known: boolean; needsReview: boolean }
    >;
    isPending: boolean;
  };

  const handleInferFromSignal = async (c: ClaimCandidate) => {
    setInferringHwid(c.hwid);
    try {
      const result = await inferMutation.mutateAsync({ hwid: c.hwid });
      if (result.alreadyExists) {
        toast.success('이미 등록된 디바이스 타입이 있습니다.', {
          description: `Device type ID: ${result.deviceTypeId} — 해당 타입을 사용하거나 수동으로 매핑하세요.`,
        });
      } else {
        if (!result.known) {
          toast.info('미식별 신호 — 수동 등록', {
            description: '알 수 없는 펌웨어 코드입니다. 빌더에서 신호 단위와 범위를 직접 입력하세요.',
          });
        }
        router.push('/admin/device-types/new?prefill=' + encodeURIComponent(JSON.stringify(result.prefill)));
      }
    } catch (err) {
      toast.error('디바이스 타입 등록 실패', { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setInferringHwid(null);
    }
  };

  const candidatesQuery = trpc.incomingDevice.listClaimCandidates.useQuery(
    { orgId, siteGroupId },
    {
      // Poll every 3 seconds while waiting for a factory-unclaimed board to become org-discovered
      refetchInterval: pendingUsbHwid !== null && reprovisionState.step === 'DONE' ? 3000 : false,
    },
  );

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const bindMutation = (trpc.incomingDevice.bindCandidateToNode.useMutation as any)({
    onSuccess: () => {
      toast.success('디바이스가 성공적으로 연결되었습니다.');
      void utils.device.list.invalidate({ orgId, siteGroupId });
      void utils.incomingDevice.listClaimCandidates.invalidate({ orgId, siteGroupId });
      void utils.incomingDevice.listForSiteGroup.invalidate({ orgId, siteGroupId });
      setPendingUsbHwid(null);
      setBindingHwid(null);
      onBindSuccess();
    },
    onError: (err: Error) => {
      toast.error('연결 실패', { description: err.message });
      setBindingHwid(null);
    },
  }) as { mutate: (input: { orgId: string; siteGroupId: string; deviceKey: string; hwid: string }) => void; isPending: boolean };

  // After reprovision completes: auto-bind when the pending hwid appears as org-discovered
  useEffect(() => {
    if (!pendingUsbHwid || reprovisionState.step !== 'DONE') return;
    const candidates = candidatesQuery.data ?? [];
    const appeared = candidates.find((c) => c.hwid === pendingUsbHwid && c.source === 'org-discovered');
    if (!appeared) return;
    setBindingHwid(pendingUsbHwid);
    bindMutation.mutate({ orgId, siteGroupId, deviceKey, hwid: pendingUsbHwid });
  }, [candidatesQuery.data, pendingUsbHwid, reprovisionState.step, orgId, siteGroupId, deviceKey, bindMutation]);

  const handleBindOrgDiscovered = (hwid: string) => {
    setBindingHwid(hwid);
    bindMutation.mutate({ orgId, siteGroupId, deviceKey, hwid });
  };

  const handleStartUsb = async (hwid: string) => {
    setPendingUsbHwid(hwid);
    await startReprovision();
  };

  const handleCreateFromPayload = (candidate: ClaimCandidate) => {
    if (!candidate.payload) return;
    createNodesFromPayload(candidate.payload, nodePosition);
    toast.success('페이로드에서 노드가 생성되었습니다.');
  };

  const candidates = (candidatesQuery.data ?? []) as ClaimCandidate[];
  const isReprovisionActive = !['IDLE', 'DONE', 'ERROR'].includes(reprovisionState.step);

  return (
    <section data-testid="claim-section">
      <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">디바이스 연결</h3>

      {candidatesQuery.isLoading ? (
        <p className="text-xs text-muted-foreground">후보 디바이스를 불러오는 중…</p>
      ) : candidates.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded border border-dashed border-border bg-muted/30 px-4 py-6 text-center">
          <Icons.Wifi className="h-5 w-5 text-muted-foreground/60" />
          <p className="text-xs text-muted-foreground">등록 가능한 디바이스가 없습니다.</p>
          <p className="text-[10px] text-muted-foreground/70">MQTT 브로커에 새 보드가 연결되면 여기에 표시됩니다.</p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {candidates.map((c) => (
            <div key={c.hwid} className="flex items-center gap-2 rounded border bg-card px-3 py-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-mono text-xs font-semibold">{c.hwid.slice(0, 16)}…</span>
                  <Badge
                    variant={c.source === 'org-discovered' ? 'default' : 'secondary'}
                    className="text-[10px]"
                  >
                    {c.source === 'org-discovered' ? '발견됨' : '미등록 공장'}
                  </Badge>
                  {c.firmwareTypeCode ? (
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {c.firmwareTypeCode}
                    </Badge>
                  ) : null}
                </div>
                <div className="mt-0.5 text-[10px] text-muted-foreground">
                  마지막 신호: {relativeTime(c.lastSeenAt)}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {isSystemAdmin && c.firmwareTypeCode && c.resolvedDeviceTypeId == null ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() => void handleInferFromSignal(c)}
                    disabled={inferMutation.isPending && inferringHwid === c.hwid}
                    data-testid="infer-device-type-button"
                  >
                    {inferMutation.isPending && inferringHwid === c.hwid ? (
                      <Icons.Loader2 className="mr-1 h-3 w-3 animate-spin" />
                    ) : (
                      <Icons.Sparkles className="mr-1 h-3 w-3" />
                    )}
                    Create device-type from signal
                  </Button>
                ) : null}
                {c.hasPayload && c.payload ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() => handleCreateFromPayload(c)}
                  >
                    <Icons.GitFork className="mr-1 h-3 w-3" />
                    노드 생성
                  </Button>
                ) : null}
                {c.source === 'org-discovered' ? (
                  <Button
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => handleBindOrgDiscovered(c.hwid)}
                    disabled={bindMutation.isPending && bindingHwid === c.hwid}
                    data-testid="bind-button"
                  >
                    {bindMutation.isPending && bindingHwid === c.hwid ? (
                      <Icons.Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      '연결'
                    )}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() => void handleStartUsb(c.hwid)}
                    disabled={isReprovisionActive || pendingUsbHwid === c.hwid}
                    data-testid="usb-button"
                  >
                    <Icons.Usb className="mr-1 h-3 w-3" />
                    USB 재프로비저닝
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* USB reprovision progress panel */}
      {pendingUsbHwid !== null && (
        <div className="mt-3 rounded border bg-card p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium">USB 재프로비저닝 진행 중</span>
            {reprovisionState.step === 'IDLE' || reprovisionState.step === 'ERROR' ? (
              <Button size="sm" variant="ghost" className="h-6 px-1 text-xs" onClick={() => { void cancelReprovision(); setPendingUsbHwid(null); }}>
                취소
              </Button>
            ) : null}
          </div>

          {reprovisionState.step !== 'IDLE' && <ReprovisionChecklist state={reprovisionState} />}

          {reprovisionState.step === 'ERROR' && reprovisionState.failure && (
            <div className="mt-2 rounded border border-red-500 bg-red-50 p-2 text-xs dark:bg-red-950">
              <div><strong>{reprovisionState.failure.step}</strong> 단계에서 실패</div>
              <div className="mt-1">{reprovisionState.failure.reason}</div>
              <Button size="sm" variant="destructive" className="mt-2 h-6 px-2 text-xs" onClick={retryReprovision}>
                재시도
              </Button>
            </div>
          )}

          {reprovisionState.step === 'DONE' && pendingUsbHwid && (
            <div className="mt-2 rounded border border-green-500 bg-green-50 p-2 text-xs dark:bg-green-950">
              프로비저닝 완료. 디바이스가 브로커에 연결되기를 기다리는 중…
            </div>
          )}

          <details className="mt-2 rounded border p-1.5">
            <summary className="cursor-pointer text-[10px] text-muted-foreground">콘솔 로그 보기</summary>
            <pre className="mt-1 max-h-40 overflow-auto font-mono text-[10px]">{reprovisionState.consoleLines.join('\n')}</pre>
          </details>
        </div>
      )}
    </section>
  );
}

// ── Unregister section ────────────────────────────────────────────────────────

interface UnregisterSectionProps {
  orgId: string;
  siteGroupId: string;
  deviceKey: string;
  onSuccess: () => void;
}

function UnregisterSection({ orgId, siteGroupId, deviceKey, onSuccess }: UnregisterSectionProps) {
  const utils = trpc.useUtils();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const unregisterMutation = (trpc.device.unregister.useMutation as any)({
    onSuccess: () => {
      toast.success('등록이 해제되었습니다. 이 디바이스는 다시 연결 후보로 표시됩니다.');
      void utils.device.list.invalidate({ orgId, siteGroupId });
      void utils.incomingDevice.listClaimCandidates.invalidate({ orgId, siteGroupId });
      void utils.incomingDevice.listForSiteGroup.invalidate({ orgId, siteGroupId });
      onSuccess();
    },
    onError: (err: Error) => {
      toast.error('등록 해제 실패', { description: err.message });
    },
  }) as { mutate: (input: { orgId: string; deviceKey: string }) => void; isPending: boolean };

  return (
    <section data-testid="unregister-section">
      <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">디바이스 등록 해제</h3>
      <div className="rounded border border-destructive/40 bg-destructive/5 px-3 py-3 space-y-2">
        <p className="text-xs text-muted-foreground">
          이 디바이스는 현재 <strong>REGISTERED</strong> 상태입니다. 등록을 해제하면 연결된 물리 보드가 미등록 상태로 돌아가 다시 연결 후보로 표시됩니다.
        </p>
        <p className="text-xs text-muted-foreground">
          캔버스의 노드는 그대로 유지되며, 언제든 다시 보드를 연결할 수 있습니다.
        </p>
        <Button
          size="sm"
          variant="destructive"
          className="h-7 px-3 text-xs"
          disabled={unregisterMutation.isPending}
          onClick={() => unregisterMutation.mutate({ orgId, deviceKey })}
          data-testid="unregister-button"
        >
          {unregisterMutation.isPending ? (
            <Icons.Loader2 className="mr-1 h-3 w-3 animate-spin" />
          ) : (
            <Icons.Unplug className="mr-1 h-3 w-3" />
          )}
          등록 해제
        </Button>
      </div>
    </section>
  );
}

// ── Orphan / reset-binding section ────────────────────────────────────────────

interface OrphanSectionProps {
  orgId: string;
  siteGroupId: string;
  deviceKey: string;
  onSuccess: () => void;
}

function OrphanSection({ orgId, siteGroupId, deviceKey, onSuccess }: OrphanSectionProps) {
  const utils = trpc.useUtils();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const resetMutation = (trpc.incomingDevice.resetOrphanedBinding.useMutation as any)({
    onSuccess: () => {
      toast.success('바인딩이 초기화되었습니다. 이 디바이스는 다시 연결 후보로 표시됩니다.');
      void utils.device.list.invalidate({ orgId, siteGroupId });
      void utils.incomingDevice.listClaimCandidates.invalidate({ orgId, siteGroupId });
      void utils.incomingDevice.listForSiteGroup.invalidate({ orgId, siteGroupId });
      onSuccess();
    },
    onError: (err: Error) => {
      toast.error('초기화 실패', { description: err.message });
    },
  }) as { mutate: (input: { orgId: string; siteGroupId: string; deviceKey: string }) => void; isPending: boolean };

  return (
    <section data-testid="orphan-section">
      <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">디바이스 바인딩 초기화</h3>
      <div className="rounded border border-destructive/40 bg-destructive/5 px-3 py-3 space-y-2">
        <p className="text-xs text-muted-foreground">
          이 노드는 <strong>ORPHANED</strong> 상태입니다. 캔버스에서 삭제된 등록 노드와 연결된 실제 디바이스입니다.
        </p>
        <p className="text-xs text-muted-foreground">
          아래 버튼을 누르면 하드웨어 바인딩이 해제되어 해당 물리 보드가 다시 연결 후보로 나타납니다. 기존 디바이스 레코드는 감사 목적으로 보존됩니다.
        </p>
        <Button
          size="sm"
          variant="destructive"
          className="h-7 px-3 text-xs"
          disabled={resetMutation.isPending}
          onClick={() => resetMutation.mutate({ orgId, siteGroupId, deviceKey })}
          data-testid="reset-binding-button"
        >
          {resetMutation.isPending ? (
            <Icons.Loader2 className="mr-1 h-3 w-3 animate-spin" />
          ) : (
            <Icons.RotateCcw className="mr-1 h-3 w-3" />
          )}
          바인딩 초기화 (재연결 가능하게)
        </Button>
      </div>
    </section>
  );
}

// ── Main dialog ────────────────────────────────────────────────────────────────

export function NodeDetailDialog({ open, onClose, manifest, data, device, identity, onEditConfig, orgId, siteGroupId, deviceKey, nodePosition }: Props) {
  const Icon = (Icons[(manifest.visual?.iconRef ?? 'Box') as keyof typeof Icons] ?? Icons.Box) as React.ComponentType<{ className?: string }>;
  const ports = manifest.ports ?? [];
  const inputs = ports.filter((p) => p.direction === 'in' || p.direction === 'bidir');
  const outputs = ports.filter((p) => p.direction === 'out' || p.direction === 'bidir');
  const config = (data.config ?? {}) as Record<string, unknown>;
  const configEntries = Object.entries(config);
  const fieldDefs = manifest.configSchema?.fields ?? [];
  const labelFor = (k: string) => fieldDefs.find((f) => f.name === k)?.label ?? k;

  const showClaimSection =
    device?.registrationState === 'UNREGISTERED' &&
    orgId != null &&
    siteGroupId != null &&
    (deviceKey ?? device?.deviceKey) != null;

  const showOrphanSection =
    device?.registrationState === 'ORPHANED' &&
    orgId != null &&
    siteGroupId != null &&
    (deviceKey ?? device?.deviceKey) != null;

  const showUnregisterSection =
    device?.registrationState === 'REGISTERED' &&
    orgId != null &&
    siteGroupId != null &&
    (deviceKey ?? device?.deviceKey) != null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Icon className="h-5 w-5" />
            <span>{manifest.displayName}</span>
            {manifest.version ? <Badge variant="secondary" className="text-[10px]">v{manifest.version}</Badge> : null}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 text-sm">
          {/* Identity */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Identity</h3>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded border bg-card px-3 py-2">
              <div className="text-xs text-muted-foreground">Type ID</div>
              <div className="font-mono text-xs">{manifest.id}</div>
              <div className="text-xs text-muted-foreground">Manufacturer</div>
              <div className="text-xs">{manifest.manufacturer ?? '—'}</div>
              <div className="text-xs text-muted-foreground">Model</div>
              <div className="text-xs">{manifest.model ?? '—'}</div>
              <div className="text-xs text-muted-foreground">Category</div>
              <div className="text-xs">{manifest.category}</div>
              {data.label ? (
                <>
                  <div className="text-xs text-muted-foreground">Label</div>
                  <div className="text-xs">{data.label}</div>
                </>
              ) : null}
              {device ? (
                <>
                  <div className="text-xs text-muted-foreground">Registration</div>
                  <div className="text-xs">{device.registrationState}</div>
                  <div className="text-xs text-muted-foreground">Identity</div>
                  <div className="font-mono text-xs">{identity ?? '—'}</div>
                  <div className="text-xs text-muted-foreground">Device Key</div>
                  <div className="font-mono text-xs">{device.deviceKey}</div>
                </>
              ) : null}
            </div>
          </section>

          {/* Assign / Claim — only for UNREGISTERED nodes when context is available */}
          {showClaimSection ? (
            <ClaimSection
              orgId={orgId!}
              siteGroupId={siteGroupId!}
              deviceKey={deviceKey ?? device!.deviceKey}
              nodePosition={nodePosition ?? { x: 0, y: 0 }}
              onBindSuccess={onClose}
            />
          ) : null}

          {/* Reset binding — only for ORPHANED nodes when context is available */}
          {showOrphanSection ? (
            <OrphanSection
              orgId={orgId!}
              siteGroupId={siteGroupId!}
              deviceKey={deviceKey ?? device!.deviceKey}
              onSuccess={onClose}
            />
          ) : null}

          {/* Unregister — only for REGISTERED nodes when context is available */}
          {showUnregisterSection ? (
            <UnregisterSection
              orgId={orgId!}
              siteGroupId={siteGroupId!}
              deviceKey={deviceKey ?? device!.deviceKey}
              onSuccess={onClose}
            />
          ) : null}

          {/* Inputs */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
              Inputs <span className="text-muted-foreground/60">({inputs.length})</span>
            </h3>
            {inputs.length === 0 ? (
              <p className="text-xs text-muted-foreground">No input ports.</p>
            ) : (
              <div className="space-y-1.5">
                {inputs.map((p) => (
                  <PortRow key={`in-${p.id}`} port={p} />
                ))}
              </div>
            )}
          </section>

          {/* Outputs */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
              Outputs <span className="text-muted-foreground/60">({outputs.length})</span>
            </h3>
            {outputs.length === 0 ? (
              <p className="text-xs text-muted-foreground">No output ports.</p>
            ) : (
              <div className="space-y-1.5">
                {outputs.map((p) => (
                  <PortRow key={`out-${p.id}`} port={p} />
                ))}
              </div>
            )}
          </section>

          {/* Configured Settings */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Configured Settings</h3>
            {configEntries.length === 0 ? (
              <p className="text-xs text-muted-foreground">No settings configured yet.</p>
            ) : (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded border bg-card px-3 py-2">
                {configEntries.map(([k, v]) => (
                  <React.Fragment key={k}>
                    <div className="text-xs text-muted-foreground">{labelFor(k)}</div>
                    <div className="text-xs font-mono break-all">{Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v)}</div>
                  </React.Fragment>
                ))}
              </div>
            )}
          </section>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button onClick={onEditConfig}>Edit Settings</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
