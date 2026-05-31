'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { trpc } from '@/lib/trpc/client';

type Props = { open: boolean; onOpenChange: (v: boolean) => void; orgId: string; rootBrokerId: string; incomingId: string };

export function LinkToExistingDeviceModal({ open, onOpenChange, orgId, rootBrokerId, incomingId }: Props) {
  const [siteId, setSiteId] = useState<string>('');
  const [deviceTypeId, setDeviceTypeId] = useState<string>('');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const utils = trpc.useUtils();

  const candidates = trpc.incomingDevice.listLinkCandidates.useQuery({
    orgId,
    rootBrokerId,
    ...(siteId ? { siteId } : {}),
    ...(deviceTypeId ? { deviceTypeId } : {}),
  });
  const linkMutation = trpc.incomingDevice.link.useMutation({
    onSuccess: async () => {
      await utils.incomingDevice.list.invalidate({ orgId, rootBrokerId });
      onOpenChange(false);
    },
  });

  const siteOptions = useMemo(() => [...new Set((candidates.data ?? []).map((d) => d.siteId))], [candidates.data]);
  const typeOptions = useMemo(() => [...new Set((candidates.data ?? []).map((d) => d.deviceTypeId))], [candidates.data]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>기존 디바이스에 연결</DialogTitle>
        </DialogHeader>
        <div className="flex gap-2">
          <select value={siteId} onChange={(e) => setSiteId(e.target.value)} aria-label="현장 필터">
            <option value="">전체 현장</option>
            {siteOptions.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
          <select value={deviceTypeId} onChange={(e) => setDeviceTypeId(e.target.value)} aria-label="디바이스 타입 필터">
            <option value="">전체 타입</option>
            {typeOptions.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </div>
        <table className="w-full text-sm">
          <thead><tr><th></th><th>이름</th><th>현장</th><th>타입</th></tr></thead>
          <tbody>
            {(candidates.data ?? []).map((d) => (
              <tr key={d.deviceKey}>
                <td><input type="radio" checked={selectedDeviceId === d.deviceKey} onChange={() => setSelectedDeviceId(d.deviceKey)} /></td>
                <td>{d.shadowUuid}</td><td>{d.siteId}</td><td>{d.deviceTypeId}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button
            onClick={() => linkMutation.mutate({ orgId, incomingId, deviceId: selectedDeviceId })}
            disabled={!selectedDeviceId || linkMutation.isPending}
          >
            연결
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
