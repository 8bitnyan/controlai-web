'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Construction } from 'lucide-react';
import { toast } from 'sonner';
import { getDeviceType, listDeviceTypes } from '@controlai-web/shared-types';
import { trpc } from '@/lib/trpc/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConnectSerialDialog } from './connect-serial-dialog';
import { DeviceTree } from './device-tree';

const REG_STATES = ['all', 'UNREGISTERED', 'REGISTERING', 'REGISTERED', 'ORPHANED'] as const;

type RegistrationState = Exclude<(typeof REG_STATES)[number], 'all'>;

function truncate(value: string | null | undefined, size: number) {
  if (!value) return '—';
  return value.length > size ? `${value.slice(0, size)}…` : value;
}

function relativeTime(value: Date | string | null | undefined) {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const abs = Math.abs(diffSec);
  if (abs < 60) return rtf.format(diffSec, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  return rtf.format(Math.round(diffSec / 86400), 'day');
}

function RegistrationBadge({ state }: { state: RegistrationState }) {
  if (state === 'REGISTERED') return null;
  if (state === 'UNREGISTERED') return <span className="inline-flex items-center gap-1 rounded border border-amber-400 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700" style={{ backgroundImage: 'repeating-linear-gradient(45deg, rgba(245,158,11,0.12) 0, rgba(245,158,11,0.12) 4px, transparent 4px, transparent 8px)' }} title="This board is not registered yet"><Construction className="h-3 w-3" />Unregistered</span>;
  if (state === 'REGISTERING') return <span className="inline-flex items-center gap-1 text-[10px] text-amber-600">Registering…</span>;
  return <span className="inline-flex items-center gap-1 text-[10px] text-red-600"><span className="h-1.5 w-1.5 rounded-full bg-red-500" />Orphaned</span>;
}

type ClaimCandidate = {
  hwid: string;
  source: 'org-discovered' | 'factory-unclaimed';
  firmwareTypeCode?: string;
  lastSeenAt: Date | string | null;
  hasPayload: boolean;
};

function ClaimCandidatesPanel({ orgId, siteGroupId }: { orgId: string; siteGroupId: string }) {
  const router = useRouter();
  const candidatesQuery = trpc.incomingDevice.listClaimCandidates.useQuery({ orgId, siteGroupId });
  const candidates = (candidatesQuery.data ?? []) as ClaimCandidate[];

  const { data: orgs } = trpc.org.list.useQuery();
  const isSystemAdmin = Boolean(orgs?.find((m) => m.orgId === orgId)?.org.isSystemAdmin);

  const [inferringHwid, setInferringHwid] = useState<string | null>(null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const inferMutation = (trpc.deviceType.inferFromSignal.useMutation as any)() as {
    mutateAsync: (input: { hwid: string; childIdHex?: string }) => Promise<
      | { alreadyExists: true; deviceTypeId: string }
      | { alreadyExists: false; prefill: Record<string, unknown>; known: boolean; needsReview: boolean }
    >;
  };

  const handleAddToCatalog = async (hwid: string) => {
    setInferringHwid(hwid);
    try {
      const result = await inferMutation.mutateAsync({ hwid });
      if (result.alreadyExists) {
        toast.success('이미 등록된 디바이스 타입이 있습니다.', {
          description: `Device type ID: ${result.deviceTypeId} — 캔버스에서 노드에 연결하세요.`,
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

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">등록 가능한 디바이스</h3>
        <Badge variant="secondary">{candidates.length}</Badge>
      </div>
      {candidatesQuery.isLoading ? (
        <p className="text-xs text-muted-foreground">불러오는 중…</p>
      ) : candidates.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded border border-dashed border-border bg-muted/30 px-4 py-6 text-center">
          <p className="text-xs text-muted-foreground">등록 가능한 디바이스가 없습니다.</p>
          <p className="text-[10px] text-muted-foreground/70">MQTT 브로커에 새 보드가 연결되면 여기에 표시됩니다.</p>
        </div>
      ) : (
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr className="border-b">
                <th className="px-3 py-2 text-left text-xs">HWID</th>
                <th className="px-3 py-2 text-left text-xs">소스</th>
                <th className="px-3 py-2 text-left text-xs">펌웨어</th>
                <th className="px-3 py-2 text-left text-xs">마지막 신호</th>
                <th className="px-3 py-2 text-right text-xs">Actions</th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((c) => (
                <tr key={c.hwid} className="border-b last:border-b-0">
                  <td className="px-3 py-2 font-mono text-xs">{c.hwid.slice(0, 16)}…</td>
                  <td className="px-3 py-2">
                    <Badge variant={c.source === 'org-discovered' ? 'default' : 'secondary'} className="text-[10px]">
                      {c.source === 'org-discovered' ? '발견됨' : '미등록 공장'}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{c.firmwareTypeCode ?? '—'}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{relativeTime(c.lastSeenAt)}</td>
                  <td className="px-3 py-2 text-right">
                    {c.source !== 'org-discovered' ? (
                      <span className="text-xs text-muted-foreground">USB 재프로비저닝 필요</span>
                    ) : isSystemAdmin ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleAddToCatalog(c.hwid)}
                        disabled={inferringHwid === c.hwid}
                      >
                        {inferringHwid === c.hwid ? '추론 중…' : '카탈로그에 추가'}
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">관리자 검토 필요</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function DevicesClient({ orgId, projectId, siteGroupId }: { orgId: string; projectId: string; siteGroupId: string }) {
  const utils = trpc.useUtils();
  const [registrationState, setRegistrationState] = useState<(typeof REG_STATES)[number]>('all');
  const [deviceTypeId, setDeviceTypeId] = useState<string>('all');
  const [parentDeviceKey, setParentDeviceKey] = useState('');
  const [serialGatewayId, setSerialGatewayId] = useState<string | null>(null);
  const gatewayList = trpc.gateway.list.useQuery({ orgId, siteGroupId });

  const listInput = {
    orgId,
    siteGroupId,
    registrationState: registrationState === 'all' ? undefined : registrationState,
    deviceTypeId: deviceTypeId === 'all' ? undefined : deviceTypeId,
    parentDeviceKey: parentDeviceKey.trim() || undefined,
  };

  const { data, isLoading } = trpc.device.list.useQuery(listInput);
  const devices = (data ?? []) as Array<{
    deviceKey: string;
    canvasNodeId: string;
    deviceTypeId: string;
    registrationState: RegistrationState;
    realUuid: string | null;
    shadowUuid: string;
    parentDeviceKey: string | null;
    lastSeenAt: Date | null;
    simulationDesired: boolean;
  }>;

  const updateDevice = trpc.device.update.useMutation({
    onSuccess: () => void utils.device.list.invalidate({ orgId, siteGroupId }),
  });

  const deviceTypes = useMemo(() => listDeviceTypes(), []);

  return (
    <>
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Devices</h2>
        <Badge variant="secondary">{devices.length}</Badge>
      </div>

      <div className="grid gap-2 md:grid-cols-3">
        <select value={registrationState} onChange={(e) => setRegistrationState(e.target.value as (typeof REG_STATES)[number])} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm">
          {REG_STATES.map((state) => <option key={state} value={state}>{state}</option>)}
        </select>
        <select value={deviceTypeId} onChange={(e) => setDeviceTypeId(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm">
          <option value="all">all device types</option>
          {deviceTypes.map((type) => <option key={type.id} value={type.id}>{type.id}</option>)}
        </select>
        <Input placeholder="parentDeviceKey" value={parentDeviceKey} onChange={(e) => setParentDeviceKey(e.target.value)} />
      </div>

      {isLoading ? <div className="text-sm text-muted-foreground">Loading devices…</div> : (
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr className="border-b">
                <th className="px-3 py-2 text-left">Label</th><th className="px-3 py-2 text-left">Category</th><th className="px-3 py-2 text-left">Device Type</th><th className="px-3 py-2 text-left">Registration</th><th className="px-3 py-2 text-left">Identity</th><th className="px-3 py-2 text-left">Parent</th><th className="px-3 py-2 text-left">Last Seen</th><th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((device) => {
                const manifest = getDeviceType(device.deviceTypeId);
                const label = truncate(device.realUuid ?? device.shadowUuid, 16);
                const identity = device.registrationState === 'REGISTERED' ? (device.realUuid ?? '—') : truncate(device.shadowUuid, 12);
                const gw = gatewayList.data?.find((g) => g.canvasNodeId === device.canvasNodeId);
                return (
                  <tr key={device.deviceKey} className="border-b last:border-b-0">
                    <td className="px-3 py-2 font-mono text-xs">{label}</td>
                    <td className="px-3 py-2">{manifest?.category ?? 'unknown'}</td>
                    <td className="px-3 py-2 font-mono text-xs">{device.deviceTypeId}</td>
                    <td className="px-3 py-2"><RegistrationBadge state={device.registrationState} /></td>
                    <td className="px-3 py-2 font-mono text-xs">{identity}</td>
                    <td className="px-3 py-2 font-mono text-xs">{truncate(device.parentDeviceKey, 12)}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{relativeTime(device.lastSeenAt)}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-end gap-2">
                        <Button asChild size="sm" variant="outline"><Link href={`/orgs/${orgId}/projects/${projectId}/sites/${siteGroupId}?selectedNodeId=${encodeURIComponent(device.canvasNodeId)}`}>Open in canvas</Link></Button>
                        <Button
                          size="sm"
                          variant={device.simulationDesired ? 'default' : 'secondary'}
                          onClick={() => updateDevice.mutate({ orgId, deviceKey: device.deviceKey, simulationDesired: !device.simulationDesired })}
                          disabled={updateDevice.isPending}
                        >
                          Sim {device.simulationDesired ? 'On' : 'Off'}
                        </Button>
                        {gw ? <Button size="sm" variant="outline" onClick={() => setSerialGatewayId(gw.id)}>Connect</Button> : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ClaimCandidatesPanel orgId={orgId} siteGroupId={siteGroupId} />
      <DeviceTree orgId={orgId} siteGroupId={siteGroupId} />
    </div>
    {serialGatewayId ? <ConnectSerialDialog open={!!serialGatewayId} onOpenChange={(o) => { if (!o) setSerialGatewayId(null); }} orgId={orgId} gatewayId={serialGatewayId} isSimulator={gatewayList.data?.find((g) => g.id === serialGatewayId)?.kind === 'simulator'} /> : null}
    </>
  );
}
