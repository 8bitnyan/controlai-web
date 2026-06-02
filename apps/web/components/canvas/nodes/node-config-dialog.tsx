'use client';

import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { TagChipInput } from '@/components/ui/tag-chip-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCanvasStore } from '@/stores/canvas-store';
import { useCanvasContext } from '../canvas-context';
import { trpc } from '@/lib/trpc/client';
import { buildZodSchemaFromConfigSchema } from '@/lib/build-zod-from-config-schema';
import type { NodeData, NodeType } from '@controlai-web/shared-types';
type ConfigField = { name: string; label?: string; type: 'string' | 'number' | 'enum' | 'boolean' | 'tags' | 'multi-select'; options?: string[] };
type JsonSchema7Subset = { fields?: ConfigField[] };

interface NodeConfigDialogProps { open: boolean; onClose: () => void; nodeId: string; nodeType: NodeType; data: NodeData; }

export function NodeConfigDialog({ open, onClose, nodeId, data }: NodeConfigDialogProps) {
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const { orgId } = useCanvasContext();
  const device = useCanvasStore((s) => s.getDeviceByCanvasNodeId(nodeId));
  const registrationState = device?.registrationState ?? 'UNREGISTERED';
  const isLocked = registrationState !== 'UNREGISTERED';
  const updateDeviceMutation = trpc.device.update.useMutation();
  const deviceTypeId = (data as NodeData & { deviceTypeId?: string }).deviceTypeId;
  const { data: manifest } = trpc.deviceType.get.useQuery({ id: deviceTypeId ?? '' }, { enabled: open && !!deviceTypeId, retry: false });
  const configSchema = ((manifest as any)?.manifest?.configSchema ?? undefined) as JsonSchema7Subset | undefined;

  function handleSave(config: Record<string, unknown>) {
    updateNodeData(nodeId, { config } as Partial<NodeData>);
    if (device && orgId && registrationState === 'UNREGISTERED') {
      updateDeviceMutation.mutate({ orgId, deviceKey: device.deviceKey, config });
    }
    onClose();
  }

  return <Dialog open={open} onOpenChange={(o) => !o && onClose()}><DialogContent className="max-w-sm"><DialogHeader><DialogTitle>Configure {data.label}</DialogTitle></DialogHeader><DynamicForm schema={configSchema} initialValue={((data as NodeData & { config?: Record<string, unknown> }).config ?? {})} isLocked={isLocked} onSave={handleSave} onCancel={onClose} /></DialogContent></Dialog>;
}

function DynamicForm({ schema, initialValue, isLocked, onSave, onCancel }: { schema?: JsonSchema7Subset; initialValue: Record<string, unknown>; isLocked: boolean; onSave: (v: Record<string, unknown>) => void; onCancel: () => void; }) {
  const zodSchema = React.useMemo(() => buildZodSchemaFromConfigSchema(schema ?? { fields: [] } as JsonSchema7Subset), [schema]);
  const { register, handleSubmit, formState: { errors }, watch, setValue } = useForm<Record<string, unknown>>({ resolver: zodResolver(zodSchema), defaultValues: initialValue });
  const fields = schema?.fields ?? [];

  return (
    <form className="space-y-4" onSubmit={handleSubmit((values) => onSave(values))}>
      {fields.length === 0 ? <p className="text-sm text-muted-foreground">No configuration</p> : null}
      {fields.map((field) => (
        <div key={field.name} className="space-y-1">
          <Label>{field.label ?? field.name}</Label>
          {field.type === 'string' && <Input disabled={isLocked} {...register(field.name)} />}
          {field.type === 'number' && <Input type="number" disabled={isLocked} {...register(field.name, { valueAsNumber: true })} />}
          {field.type === 'enum' && (
            <Select value={String(watch(field.name) ?? '')} onValueChange={(v) => setValue(field.name, v)} disabled={isLocked}>
              <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
              <SelectContent>{(field.options ?? []).map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
            </Select>
          )}
          {field.type === 'boolean' && <input type="checkbox" checked={Boolean(watch(field.name))} onChange={(e) => setValue(field.name, e.currentTarget.checked)} disabled={isLocked} />}
          {field.type === 'tags' && <TagChipInput value={(watch(field.name) as string[] | undefined) ?? []} onChange={(v) => setValue(field.name, v)} disabled={isLocked} />}
          {field.type === 'multi-select' && (
            <div className="space-y-1">{(field.options ?? []).map((o) => {
              const current = new Set(((watch(field.name) as string[] | undefined) ?? []));
              return <label key={o} className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={isLocked} checked={current.has(o)} onChange={(e) => { if (e.currentTarget.checked) current.add(o); else current.delete(o); setValue(field.name, [...current]); }} /><span>{o}</span></label>;
            })}</div>
          )}
          {errors[field.name] ? <p className="text-xs text-destructive">{String(errors[field.name]?.message ?? 'Invalid value')}</p> : null}
        </div>
      ))}
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
        <Button type="submit" size="sm">Save</Button>
      </div>
    </form>
  );
}
