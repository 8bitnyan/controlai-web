'use client';

import React, { useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { trpc } from '@/lib/trpc/client';
import { useCanvasStore } from '@/stores/canvas-store';

type Props = { open: boolean; onClose: () => void; deviceTypeId: string; nodeId?: string; fromVersion: string; mode: 'single' | 'bulk' };

export function UpgradeNodeModal({ open, onClose, deviceTypeId, nodeId, fromVersion, mode }: Props) {
  const { data } = (trpc.deviceType.get.useQuery as any)({ id: deviceTypeId }, { enabled: open });
  const currentVersion = data?.version ?? fromVersion;
  const diff = (trpc.deviceType.diffVersions.useQuery as any)({ id: deviceTypeId, fromVersion, toVersion: currentVersion }, { enabled: open && !!currentVersion });
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const setEdges = useCanvasStore((s) => s.setEdges);
  const markDirty = useCanvasStore((s) => s.markDirty);
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const removedPorts = useMemo(() => (diff.data?.issues ?? []).filter((i: any) => i.kind === 'port_removed').map((i: any) => i.portId), [diff.data]);
  const replacementPorts = useMemo(() => ((data?.manifest as any)?.ports ?? []).map((p: any) => p.id), [data]);

  const applyUpgrade = () => {
    const targetNodes = mode === 'bulk' ? nodes.filter((n) => (n.data as any)?.deviceTypeId === deviceTypeId) : nodes.filter((n) => n.id === nodeId);
    for (const n of targetNodes) updateNodeData(n.id, { deviceTypeVersion: currentVersion } as any);
    if (removedPorts.length > 0) {
      const nextEdges = edges.filter((e) => {
        const m = e.sourceHandle && removedPorts.includes(e.sourceHandle) ? mapping[e.sourceHandle] : e.targetHandle && removedPorts.includes(e.targetHandle) ? mapping[e.targetHandle] : undefined;
        return m !== 'drop';
      }).map((e) => ({ ...e, sourceHandle: e.sourceHandle && mapping[e.sourceHandle] && mapping[e.sourceHandle] !== 'drop' ? mapping[e.sourceHandle] : e.sourceHandle, targetHandle: e.targetHandle && mapping[e.targetHandle] && mapping[e.targetHandle] !== 'drop' ? mapping[e.targetHandle] : e.targetHandle }));
      setEdges(nextEdges as any);
    }
    markDirty();
    onClose();
  };

  return <Dialog open={open} onOpenChange={(o) => !o && onClose()}><DialogContent><DialogHeader><DialogTitle>Upgrade node</DialogTitle></DialogHeader>
    {(diff.data?.issues ?? []).map((i: any, idx: number) => <p key={idx} className="text-sm">{i.detail ?? i.kind}</p>)}
    {removedPorts.map((oldPort: string) => <div key={oldPort} className="space-y-1"><p className="text-sm">{oldPort}</p><Select value={mapping[oldPort] ?? 'drop'} onValueChange={(v) => setMapping((m) => ({ ...m, [oldPort]: v }))}><SelectTrigger><SelectValue placeholder="Drop" /></SelectTrigger><SelectContent><SelectItem value="drop">Drop</SelectItem>{replacementPorts.map((p: string) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent></Select></div>)}
    <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button onClick={applyUpgrade}>{mode === 'bulk' ? 'Upgrade all outdated of this type' : 'Upgrade this node'}</Button></div>
  </DialogContent></Dialog>;
}
