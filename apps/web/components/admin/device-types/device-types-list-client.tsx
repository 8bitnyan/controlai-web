'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { trpc } from '@/lib/trpc/client';

const CATEGORIES = ['sensor', 'gateway', 'broker', 'ingest', 'tsdb', 'monitoring'] as const;

export function DeviceTypesListClient({ initialItems = [] as any[] }: { initialItems?: any[] }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | undefined>();
  const utils = trpc.useUtils();
  const listQuery = trpc.deviceType.list.useQuery({ take: 50, skip: 0, search: query || undefined, category });
  trpc.stream.deviceTypeOnChanged.useSubscription(undefined, {
    onData: () => {
      void listQuery.refetch();
      void utils.deviceType.list.invalidate();
      void utils.deviceType.get.invalidate();
      void utils.deviceType.allKnownTags.invalidate();
    },
  });
  trpc.deviceType.allKnownTags.useQuery();
  const deleteMutation = trpc.deviceType.delete.useMutation({ onSuccess: () => void utils.deviceType.list.invalidate() });
  const rows = useMemo(() => (listQuery.data ?? initialItems).filter((x: any) => (!query || `${x.displayName} ${x.id}`.toLowerCase().includes(query.toLowerCase())) && (!category || x.category === category)), [listQuery.data, initialItems, query, category]);

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-20 -mx-6 border-b bg-background/95 px-6 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="flex items-center gap-2">
          <Input placeholder="Search device types" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Button asChild><Link href="/admin/device-types/new">New</Link></Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((c) => (
          <Button key={c} size="sm" variant={category === c ? 'default' : 'outline'} onClick={() => setCategory(category === c ? undefined : c)}>{c}</Button>
        ))}
      </div>
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b"><th className="p-2 text-left">Name</th><th className="p-2 text-left">ID</th><th className="p-2 text-left">Category</th><th className="p-2 text-left">Version</th><th className="p-2 text-left">Actions</th></tr></thead>
          <tbody>
            {rows.slice(0, 50).map((r: any) => (
              <DeviceTypeRow key={r.id} row={r} onDelete={async () => { await deleteMutation.mutateAsync({ id: r.id }); }} />
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}

function DeviceTypeRow({ row, onDelete }: { row: any; onDelete: () => Promise<void> }) {
  const refsQuery = trpc.deviceType.countReferences.useQuery({ id: row.id });
  const refs = (refsQuery.data?.deviceCount ?? 0) + (refsQuery.data?.nodeConfigCount ?? 0);
  return (
    <tr className="border-b hover:bg-muted/50">
      <td className="p-2">{row.displayName}</td>
      <td className="p-2 font-mono">{row.id}</td>
      <td className="p-2">{row.category}</td>
      <td className="p-2">{row.currentVersion}</td>
      <td className="p-2">
        <div className="flex items-center gap-2">
          <Link className="underline" href={`/admin/device-types/${row.id}/edit`}>Edit</Link>
          <Button size="sm" variant="outline" disabled={refs > 0} title={refs > 0 ? `In use (${refs})` : undefined} onClick={() => void onDelete()}>Delete</Button>
        </div>
      </td>
    </tr>
  );
}
