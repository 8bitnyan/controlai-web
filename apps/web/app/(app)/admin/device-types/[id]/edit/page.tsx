import { DeviceTypeEditor } from '@/components/admin/device-types/device-type-editor';
import { createServerCaller } from '@/lib/trpc/server';
import { notFound } from 'next/navigation';

interface Props {
  params: Promise<{ id: string }>;
}

export default async function EditDeviceTypePage({ params }: Props) {
  const { id } = await params;
  const caller = await createServerCaller();
  const initialValue = await caller.deviceType.get({ id }).catch(() => null);
  if (!initialValue) notFound();

  return (
    <div className="mx-auto w-full max-w-screen-2xl space-y-6 px-6 py-8 lg:px-10 lg:py-10">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Edit Device Type</h1>
          <p className="text-sm text-muted-foreground">Update manifest fields, ports, and compatibility settings for this device type.</p>
        </div>
      </div>
      <DeviceTypeEditor mode="edit" initialValue={initialValue} />
    </div>
  );
}
