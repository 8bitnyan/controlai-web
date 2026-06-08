import { DeviceTypeEditor } from '@/components/admin/device-types/device-type-editor';
import { createServerCaller } from '@/lib/trpc/server';

export default async function NewDeviceTypePage({
  searchParams,
}: {
  searchParams: Promise<{ prefill?: string }>;
}) {
  const caller = await createServerCaller();
  const [allTags, sp] = await Promise.all([caller.deviceType.allKnownTags(), searchParams]);

  let initialValue: Record<string, unknown> = {};
  if (sp.prefill) {
    try {
      initialValue = JSON.parse(decodeURIComponent(sp.prefill));
    } catch {
      // Malformed prefill — fall back to empty form defaults.
    }
  }

  return (
    <div className="mx-auto w-full max-w-screen-2xl space-y-6 px-6 py-8 lg:px-10 lg:py-10">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">New Device Type</h1>
          <p className="text-sm text-muted-foreground">Create a reusable device type manifest for nodes and provisioning.</p>
        </div>
      </div>
      <DeviceTypeEditor mode="new" initialValue={initialValue} knownTags={allTags} />
    </div>
  );
}
