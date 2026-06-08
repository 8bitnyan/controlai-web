'use client';
import { useEffect, useMemo, useState } from 'react';
import React from 'react';
import * as Icons from 'lucide-react';
import { listDeviceTypes } from '@controlai-web/shared-types';
import { Input } from '@/components/ui/input';
import { useCanvasContext } from './canvas-context';
import { trpc } from '@/lib/trpc/client';

const tabs = ['sensor', 'gateway', 'broker', 'ingest', 'tsdb', 'monitoring'] as const;

export function NodePalette() {
  const { orgId } = useCanvasContext();
  const trpcUtils = trpc.useUtils();
  trpc.stream.deviceTypeOnChanged.useSubscription(undefined, {
    onData: () => {
      void trpcUtils.deviceType.list.invalidate();
      void trpcUtils.deviceType.get.invalidate();
      void trpcUtils.deviceType.allKnownTags.invalidate();
    },
  });
  const [search, setSearch] = useState('');
  const [active, setActive] = useState<(typeof tabs)[number]>('sensor');
  // All code manifests (including gateway and sensor) are part of the curated
  // catalog and are draggable. DB types are merged in below.
  const builtin = useMemo(() => listDeviceTypes(), []);
  const dbList = trpc.deviceType.list.useQuery({ take: 100, skip: 0 });
  const all = useMemo(() => {
    const map = new Map<string, ReturnType<typeof listDeviceTypes>[number]>();
    for (const m of builtin) map.set(m.id, m);
    const dbItems = (Array.isArray(dbList.data) ? dbList.data : (dbList.data as any)?.items ?? []) as Array<any>;
    for (const row of dbItems) {
      if (map.has(row.id)) continue;
      // Surface DB-only admin types as palette entries with a minimal manifest shape.
      map.set(row.id, {
        id: row.id,
        displayName: row.displayName,
        manufacturer: row.manufacturer ?? '',
        model: row.model ?? '',
        category: String(row.category).toLowerCase() as any,
        firmwareTypeIds: [],
        ports: [],
        visual: { iconRef: 'Box', accentColor: '#6366f1' },
        constraints: { minIntervalMs: 100 },
      } as any);
    }
    return Array.from(map.values());
  }, [builtin, dbList.data]);
  const key = `controlai:palette:recent:${orgId}`;
  // Read localStorage in useEffect only to avoid SSR/CSR hydration mismatch.
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    if (!orgId) return;
    try {
      setRecent(JSON.parse(localStorage.getItem(key) ?? '[]') as string[]);
    } catch {
      setRecent([]);
    }
  }, [key, orgId]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const source = q ? all : all.filter((m) => m.category === active);
    return source.filter((m) => !q || `${m.displayName} ${m.manufacturer ?? ''} ${m.model ?? ''} ${(m.firmwareTypeIds ?? []).join(' ')}`.toLowerCase().includes(q));
  }, [all, active, search]);
  function onDragStart(event: React.DragEvent, deviceTypeId: string) {
    event.dataTransfer.setData('application/reactflow-devicetypeid', deviceTypeId);
    event.dataTransfer.effectAllowed = 'move';
    if (orgId) {
      const next = [deviceTypeId, ...recent.filter((r) => r !== deviceTypeId)].slice(0, 8);
      localStorage.setItem(key, JSON.stringify(next));
      setRecent(next);
    }
  }

  return (
    <aside
      className="flex w-48 flex-col gap-2 rounded-lg border bg-background p-3 shadow-sm"
      aria-label="Node palette"
    >
      <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search device types" className="h-8" />
      <div className="grid grid-cols-2 gap-1">{tabs.map((t) => <button key={t} type="button" className="rounded border px-2 py-1 text-[10px] capitalize" onClick={() => setActive(t)}>{t}</button>)}</div>
      {search.trim() === '' && recent.length > 0 && <div className="text-[10px] text-muted-foreground">Recently used: {recent.join(', ')}</div>}
      {filtered.map((item) => {
        const Icon = (Icons[item.visual.iconRef as keyof typeof Icons] ?? Icons.Box) as React.ComponentType<{ className?: string }>;
        return (
        <div
          key={item.id}
          draggable
           onDragStart={(e) => onDragStart(e, item.id)}
          className="flex cursor-grab items-start gap-2 rounded-md border-2 bg-white p-2 shadow-sm active:cursor-grabbing hover:bg-muted/30 select-none"
          role="button"
          aria-label={`Drag to add ${item.displayName} node`}
          tabIndex={0}
        >
          <Icon className="mt-0.5 h-4 w-4" />
          <div className="min-w-0">
            <div className="text-xs font-semibold">
              {item.displayName}
            </div>
            <div className="text-[10px] text-muted-foreground leading-tight mt-0.5">
              {search.trim() ? `${item.category} · ${item.id}` : item.id}
            </div>
          </div>
        </div>
      )})}
    </aside>
  );
}
