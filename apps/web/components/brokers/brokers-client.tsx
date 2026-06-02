'use client';

import React from 'react';
import { useMemo } from 'react';
import Link from 'next/link';
import { MoreHorizontal, Copy, Server } from 'lucide-react';
import { trpc } from '@/lib/trpc/client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';

export function BrokersClient({ orgId, projectId, siteGroupId, onCreate }: { orgId: string; projectId: string; siteGroupId: string; onCreate?: () => void }) {
  const utils = trpc.useUtils();
  const { data: sites = [], isLoading } = trpc.broker.list.useQuery({ orgId, siteGroupId });
  const { data: rawNodeConfig } = trpc.nodeConfig.load.useQuery({ orgId, siteGroupId });
  const nodeConfig = rawNodeConfig as { nodes?: Array<{ id: string }> } | null | undefined;
  const unbind = trpc.broker.unbind.useMutation({ onSuccess: () => void utils.broker.list.invalidate({ orgId, siteGroupId }) });
  const fork = trpc.broker.fork.useMutation({
    onSuccess: (data) => {
      if (data.requiresApply) {
        toast.success('브로커가 분리되었습니다. 새 인증서 발급을 위해 Apply를 실행하세요.');
      }
      void utils.broker.list.invalidate({ orgId, siteGroupId });
    },
  });
  const del = trpc.broker.delete.useMutation({ onSuccess: () => void utils.broker.list.invalidate({ orgId, siteGroupId }) });
  const create = trpc.broker.create.useMutation({ onSuccess: () => void utils.broker.list.invalidate({ orgId, siteGroupId }) });

  const nodeIds = useMemo(() => new Set(((nodeConfig?.nodes as Array<{ id: string }> | undefined) ?? []).map((n) => n.id)), [nodeConfig?.nodes]);
  const brokerNames = useMemo(() => new Map(sites.map((broker) => [broker.id, broker.name])), [sites]);
  const isInherited = sites.length > 0 && sites.every((broker) => broker.inherited === true);
  const systemRootBrokerId =
    sites.find((broker) => broker.isSystemRoot)?.id ??
    sites.find((broker) => broker.parentBrokerId !== null)?.parentBrokerId ??
    null;

  if (isLoading) return <div className="text-sm text-muted-foreground">브로커 불러오는 중…</div>;
  if (sites.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed px-6 py-12 text-center">
        <Server className="mb-4 h-10 w-10 text-muted-foreground/50" />
        <h2 className="text-lg font-semibold tracking-tight text-foreground">아직 브로커가 없습니다</h2>
        <p className="mb-6 max-w-sm text-sm text-muted-foreground">이 현장에서 사용할 MQTT 브로커를 추가하세요</p>
        {onCreate ? <Button onClick={onCreate}>새 브로커 추가</Button> : null}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-sm font-medium">이 현장의 브로커</h2>
        <p className="text-xs text-muted-foreground">브로커는 MQTT 메시지 브로커 인스턴스로, 장치 데이터를 수집하고 처리합니다.</p>
      </div>
      {isInherited ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
          <p className="text-sm">이 현장은 부모 현장의 브로커를 사용 중입니다.</p>
          <Button
            size="sm"
            onClick={() => {
              if (!systemRootBrokerId) return;
              create.mutate({
                orgId,
                siteGroupId,
                parentBrokerId: systemRootBrokerId,
                isDefault: true,
                name: '기본 브로커',
              });
            }}
            disabled={!systemRootBrokerId || create.isPending}
          >
            브로커 분리 (이 현장에서 독립 사용)
          </Button>
        </div>
      ) : null}
      <div className="rounded-lg border overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-muted/50"><tr className="border-b"><th className="px-3 py-2 text-left">Node / Name</th><th className="px-3 py-2 text-left">Kind</th><th className="px-3 py-2 text-left">Site ID</th><th className="px-3 py-2 text-left">Tenant ID</th><th className="px-3 py-2 text-left">SNI</th><th className="px-3 py-2 text-left">Bridge Cert</th><th className="px-3 py-2 text-right">Actions</th></tr></thead>
        <tbody>
          {sites.map((site) => {
            const orphan = Boolean(site.canvasNodeId && !nodeIds.has(site.canvasNodeId));
            return (
              <BrokerRow
                key={site.id}
                site={site}
                orphan={orphan}
                orgId={orgId}
                projectId={projectId}
                siteGroupId={siteGroupId}
                brokerNames={brokerNames}
                onFork={(brokerId) => fork.mutate({ brokerId, orgId })}
                onUnbind={(siteId) => unbind.mutate({ siteId })}
                onDelete={(siteId) => del.mutate({ orgId, siteId })}
              />
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function CopyBtn({ value }: { value: string }) {
  return <button type="button" className="ml-1 align-middle opacity-70 hover:opacity-100" onClick={() => void navigator.clipboard.writeText(value)}><Copy className="h-3 w-3" /></button>;
}

type BrokerSite = {
  id: string;
  name: string;
  isDefault?: boolean;
  isSystemRoot?: boolean;
  parentBrokerId: string | null;
  canvasNodeId: string | null;
  brokerKind: string | null;
  controlaiSiteId: string | null;
  controlaiTenantId: string | null;
  tlsServername: string | null;
  hasMqttCert: boolean;
  inherited?: boolean;
};

function BrokerRow({
  site,
  orphan,
  orgId,
  projectId,
  siteGroupId,
  brokerNames,
  onFork,
  onUnbind,
  onDelete,
}: {
  site: BrokerSite;
  orphan: boolean;
  orgId: string;
  projectId: string;
  siteGroupId: string;
  brokerNames: Map<string, string>;
  onFork: (brokerId: string) => void;
  onUnbind: (siteId: string) => void;
  onDelete: (siteId: string) => void;
}) {
  const { data: incomingRows } = trpc.incomingDevice.list.useQuery({ orgId, rootBrokerId: site.id, status: ['NEW'], take: 1 });
  const incomingCount = incomingRows?.length ?? 0;
  return (
    <tr className="border-b last:border-b-0">
      <td className="px-3 py-2 text-xs">
        <div className="flex items-center gap-1.5 font-medium">
          <span>{site.name}</span>
          {site.isDefault ? <Badge variant="secondary">기본</Badge> : null}
          {site.isSystemRoot ? <Badge variant="default">시스템 루트</Badge> : null}
        </div>
        {site.parentBrokerId ? (
          <div className="text-[11px] text-muted-foreground">← 부모: {brokerNames.get(site.parentBrokerId) ?? '—'}</div>
        ) : null}
        <div className="text-muted-foreground font-mono">{site.canvasNodeId ?? 'Unbound'}</div>
        {orphan && <div className="text-amber-600">Drift: bound node missing from canvas</div>}
        {incomingCount > 0 ? (
          <Link href={`/orgs/${orgId}/projects/${projectId}/sites/${siteGroupId}/brokers/${site.id}/incoming`} className="mt-1 inline-flex">
            <Badge variant="default">들어오는: {incomingCount}</Badge>
          </Link>
        ) : null}
      </td>
      <td className="px-3 py-2">{site.brokerKind ?? '—'}</td>
      <td className="px-3 py-2 text-xs font-mono">{site.controlaiSiteId ?? '—'} {site.controlaiSiteId && <CopyBtn value={site.controlaiSiteId} />}</td>
      <td className="px-3 py-2 text-xs font-mono">{site.controlaiTenantId ?? '—'} {site.controlaiTenantId && <CopyBtn value={site.controlaiTenantId} />}</td>
      <td className="px-3 py-2 text-xs font-mono" title={site.tlsServername ?? ''}>{site.tlsServername ? `${site.tlsServername.slice(0, 24)}…` : '—'} {site.tlsServername && <CopyBtn value={site.tlsServername} />}</td>
      <td className="px-3 py-2"><Badge variant={site.hasMqttCert ? 'default' : 'secondary'}>{site.hasMqttCert ? 'Present' : 'Missing'}</Badge></td>
      <td className="px-3 py-2 text-right">
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="sm"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem disabled>Issue mqtt-bridge cert (Coming soon)</DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => onFork(site.id)}
              disabled={site.isSystemRoot || site.parentBrokerId === null}
            >
              부모에서 분리 (포크)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onUnbind(site.id)}>Detach from canvas</DropdownMenuItem>
            {!site.isSystemRoot ? (
              <DropdownMenuItem onClick={() => onDelete(site.id)} disabled={Boolean(site.controlaiTenantId)}>브로커 삭제</DropdownMenuItem>
            ) : null}
            <DropdownMenuItem asChild><Link href={`/orgs/${orgId}/projects/${projectId}/sites/${siteGroupId}`}>Open in Canvas</Link></DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  );
}
