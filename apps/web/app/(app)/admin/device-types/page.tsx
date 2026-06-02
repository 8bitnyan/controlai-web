import { DeviceTypesListClient } from '@/components/admin/device-types/device-types-list-client';
import { createServerCaller } from '@/lib/trpc/server';

export default async function DeviceTypesPage() {
  const caller = await createServerCaller();
  const initialItems = await caller.deviceType.list({ take: 50, skip: 0 });
  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-6 py-8 lg:px-10 lg:py-10">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Device Types ({initialItems.length})</h1>
          <p className="text-sm text-muted-foreground">Browse and manage reusable device manifests used across your deployment.</p>
        </div>
      </div>
      <DeviceTypesListClient initialItems={initialItems} />
    </div>
  );
}
