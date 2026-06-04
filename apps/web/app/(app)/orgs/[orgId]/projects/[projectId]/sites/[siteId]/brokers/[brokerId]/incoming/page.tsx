'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { trpc } from '@/lib/trpc/client';
import { Button } from '@/components/ui/button';
import { IncomingDevicesTable } from '@/components/brokers/incoming-devices-table';
import { LinkToExistingDeviceModal } from '@/components/brokers/link-to-existing-device-modal';
import { isIncomingDeviceUpsertedEvent, isBrokerMessage, useSiteInbound } from '@/hooks/use-site-inbound';
import { useLiveTelemetryStore } from '@/stores/live-telemetry-store';
import { LiveBrokerLog } from '@/components/brokers/live-broker-log';
import type { SiteGroupInboundEvent } from '@controlai-web/shared-types';

type Props = { params: Promise<{ orgId: string; projectId: string; siteId: string; brokerId: string }> };

export default function IncomingPage({ params }: Props) {
  const [resolved, setResolved] = useState<{ orgId: string; projectId: string; siteId: string; brokerId: string } | null>(null);
  const [onlyNew, setOnlyNew] = useState(true);
  const [linkOpen, setLinkOpen] = useState(false);
  const [selectedIncomingId, setSelectedIncomingId] = useState<string>('');
  const router = useRouter();
  const utils = trpc.useUtils();

  void Promise.resolve(params).then((v) => setResolved((prev) => prev ?? v));

  const orgId = resolved?.orgId ?? '';
  const brokerId = resolved?.brokerId ?? '';
  const siteId = resolved?.siteId ?? '';

  const { data: pool } = trpc.broker.getPoolId.useQuery({ orgId, brokerId }, { enabled: Boolean(orgId && brokerId) });
  const filter = useMemo(() => (onlyNew ? (['NEW'] as any) : undefined), [onlyNew]);
  const poolId = pool ?? undefined;
  const { data: rows = [] } = (trpc as any).incomingDevice.list.useQuery(
    { orgId, rootBrokerId: poolId, status: filter },
    { enabled: Boolean(orgId && poolId) },
  );
  const sweep = (trpc as any).incomingDevice.sweep.useMutation({
    onSuccess: () => void utils.incomingDevice.list.invalidate({ orgId, rootBrokerId: poolId }),
  });
  const dismiss = (trpc as any).incomingDevice.dismiss?.useMutation?.({ onSuccess: () => void utils.incomingDevice.list.invalidate({ orgId, rootBrokerId: poolId }) });
  const pin = (trpc as any).incomingDevice.pin?.useMutation?.({ onSuccess: () => void utils.incomingDevice.list.invalidate({ orgId, rootBrokerId: poolId }) });

  // Single EventSource for this page: handles both upsert invalidation AND
  // populating the shared live-telemetry-store raw ring (for LiveBrokerLog).
  useSiteInbound({
    orgId,
    siteGroupId: siteId,
    enabled: Boolean(orgId && siteId),
    onMessage: (msg) => {
      if (isIncomingDeviceUpsertedEvent(msg)) {
        void utils.incomingDevice.list.invalidate({ orgId, rootBrokerId: poolId });
        return;
      }
      if (isBrokerMessage(msg)) {
        // Feed the shared ring so LiveBrokerLog can read it without opening
        // its own EventSource.
        useLiveTelemetryStore.getState().ingestRaw(msg as unknown as SiteGroupInboundEvent);
      }
    },
  });

  return (
    <div className="space-y-4 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">들어오는 디바이스</h1>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setOnlyNew((v) => !v)}>{onlyNew ? 'ALL 보기' : 'NEW만 보기'}</Button>
          <Button
            variant="outline"
            onClick={() => {
              if (window.confirm('30일이 지난 항목을 정리할까요?')) sweep.mutate({ orgId, olderThanDays: 30 });
            }}
          >
            오래된 항목 정리
          </Button>
        </div>
      </div>

      <IncomingDevicesTable
        rows={rows}
        onLink={(row: any) => {
          setSelectedIncomingId(row.id);
          setLinkOpen(true);
        }}
        onRegister={(row: any) => {
          router.push(`/orgs/${orgId}/projects/${resolved?.projectId ?? ''}/sites/${siteId}/devices/create?realUuid=${encodeURIComponent(row.hwid ?? '')}&incomingId=${encodeURIComponent(row.id)}`);
        }}
        onDismiss={(row: any) => dismiss?.mutate?.({ orgId, incomingId: row.id })}
        onPin={(row: any) => pin?.mutate?.({ orgId, incomingId: row.id })}
        statusFilter={filter}
        onStatusFilterToggle={() => setOnlyNew((v) => !v)}
      />

      <LiveBrokerLog />

      <LinkToExistingDeviceModal
        open={linkOpen}
        onOpenChange={setLinkOpen}
        orgId={orgId}
        rootBrokerId={poolId ?? ''}
        incomingId={selectedIncomingId}
      />
    </div>
  );
}
