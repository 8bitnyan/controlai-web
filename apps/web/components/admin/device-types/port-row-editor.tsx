'use client';

import React, { useState } from 'react';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { TagChipInput } from '@/components/ui/tag-chip-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type Direction = 'in' | 'out' | 'bidir';

const RESERVED_TAGS = ['mqtt-stream', 'metric-stream', 'rs485-uplink'];
const PORT_TYPES = [
  { value: 'rs485-bus', label: 'RS485 Bus' },
  { value: 'mqtt-topic', label: 'MQTT Topic' },
  { value: 'analog-input', label: 'Analog Input' },
  { value: 'lorawan-uplink', label: 'LoRaWAN Uplink' },
  { value: 'ethernet', label: 'Ethernet' },
  { value: 'usb-serial', label: 'USB Serial' },
] as const;

function nextDefaultId(direction: Direction, ids: string[]) {
  const base = direction === 'in' ? 'input' : direction === 'out' ? 'output' : 'bidir';
  let index = 1;
  while (ids.includes(`${base}-${index}`)) index += 1;
  return `${base}-${index}`;
}

export function PortRowEditor({ name = 'ports', direction, edgeCount, knownTags = [] }: { name?: 'ports'; direction: Direction; edgeCount?: (portId: string) => number; knownTags?: string[] }) {
  const { control, register, watch, setValue } = useFormContext<any>();
  const { fields, append, remove, move } = useFieldArray({ control, name });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const visibleIndexes = fields
    .map((f, i) => ({ i, direction: watch(`${name}.${i}.direction`) as Direction, id: watch(`${name}.${i}.id`) ?? '' }))
    .filter((f) => f.direction === direction);
  const sectionLabel = direction === 'in' ? 'Input' : direction === 'out' ? 'Output' : 'Bidir';

  return <div className="space-y-2">
    {visibleIndexes.length === 0 ? <p className="text-sm text-muted-foreground">No {direction === 'in' ? 'input' : direction === 'out' ? 'output' : 'bidirectional'} ports — click + Add {sectionLabel} Port to start.</p> : null}
    {visibleIndexes.map(({ i }) => {
      const f = fields[i]!;
      const id = watch(`${name}.${i}.id`) ?? '';
      const collapsed = open[f.id] === false;
      const dup = fields.filter((_, idx) => (watch(`${name}.${idx}.id`) || '') === id && id).length > 1;
      return <div key={f.id} className="rounded border p-2">
        <div className="mb-2 flex items-center justify-between">
          <button type="button" className="text-xs text-muted-foreground" onClick={() => setOpen((p) => ({ ...p, [f.id]: !collapsed }))}>{collapsed ? '▶' : '▼'} {id || 'unnamed'}</button>
          <div className="space-x-1">
            <button type="button" aria-label={`move-up-${i}`} onClick={() => i > 0 && move(i, i - 1)}>↑</button>
            <button type="button" aria-label={`move-down-${i}`} onClick={() => i < fields.length - 1 && move(i, i + 1)}>↓</button>
            <button type="button" onClick={() => { const msg = `Remove port ${id || i}?${edgeCount ? ` (${edgeCount(id)} edges)` : ''}`; if (globalThis.confirm(msg)) remove(i); }}>✕</button>
          </div>
        </div>
        {collapsed ? <span className="ml-2 text-xs">{watch(`${name}.${i}.portType`) || 'mqtt-topic'}</span> : <div className="space-y-2">
          <input aria-label={`id-${i}`} placeholder="sensor-input" {...register(`${name}.${i}.id`)} className="w-full rounded border px-2 py-1" />
          {!/^[a-z][a-z0-9-]*$/.test(id || 'a') ? <p className="text-xs text-destructive">Invalid id</p> : null}
          {dup ? <p className="text-xs text-destructive">Duplicate id</p> : null}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Physical count <span className="text-muted-foreground/60">(× handles)</span></p>
              <input aria-label={`count-${i}`} type="number" min={1} max={64} className="w-full rounded border px-2 py-1" placeholder="1" {...register(`${name}.${i}.count`, { valueAsNumber: true, setValueAs: (v) => (v === '' || Number.isNaN(v) ? undefined : Number(v)) })} />
              <p className="mt-0.5 text-[10px] text-muted-foreground">e.g. 8 for a board with 8 RS485 connectors</p>
            </div>
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Bundle size <span className="text-muted-foreground/60">(ports per cable)</span></p>
              <input aria-label={`bundleSize-${i}`} type="number" min={1} max={16} className="w-full rounded border px-2 py-1" placeholder="1" {...register(`${name}.${i}.bundleSize`, { valueAsNumber: true, setValueAs: (v) => (v === '' || Number.isNaN(v) ? undefined : Number(v)) })} />
              <p className="mt-0.5 text-[10px] text-muted-foreground">e.g. 4 if one cable uses 4 lines together</p>
            </div>
          </div>

          {direction !== 'out' ? <div><p className="mb-1 text-xs text-muted-foreground">Allowed (accepts)</p><TagChipInput value={watch(`${name}.${i}.accepts`) ?? []} onChange={(v) => setValue(`${name}.${i}.accepts`, v)} reservedTags={RESERVED_TAGS} /></div> : null}
          {direction !== 'in' ? <div><p className="mb-1 text-xs text-muted-foreground">Provides (output tags)</p><TagChipInput value={watch(`${name}.${i}.provides`) ?? []} onChange={(v) => setValue(`${name}.${i}.provides`, v)} reservedTags={RESERVED_TAGS} /></div> : null}

          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">Advanced</summary>
            <div className="mt-2 space-y-2">
              <div>
                <p className="mb-1 text-xs text-muted-foreground">portType</p>
                <Select value={watch(`${name}.${i}.portType`) ?? 'mqtt-topic'} onValueChange={(next) => setValue(`${name}.${i}.portType`, next)}>
                  <SelectTrigger aria-label={`portType-${i}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PORT_TYPES.map((opt) => <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <p className="mb-1 text-xs text-muted-foreground">maxCount <span className="text-muted-foreground/60">(max instances of this port)</span></p>
                <input aria-label={`maxCount-${i}`} type="number" min={1} className="w-full rounded border px-2 py-1" {...register(`${name}.${i}.maxCount`, { valueAsNumber: true })} />
              </div>
              {direction === 'in' ? <div><p className="mb-1 text-xs text-muted-foreground">Provides (optional)</p><TagChipInput value={watch(`${name}.${i}.provides`) ?? []} onChange={(v) => setValue(`${name}.${i}.provides`, v)} reservedTags={RESERVED_TAGS} /></div> : null}
              {direction === 'out' ? <div><p className="mb-1 text-xs text-muted-foreground">Accepts (optional)</p><TagChipInput value={watch(`${name}.${i}.accepts`) ?? []} onChange={(v) => setValue(`${name}.${i}.accepts`, v)} reservedTags={RESERVED_TAGS} /></div> : null}
            </div>
          </details>
        </div>}
      </div>;
    })}
    <button type="button" onClick={() => append({ id: nextDefaultId(direction, fields.map((_, idx) => watch(`${name}.${idx}.id`) ?? '')), direction, portType: 'mqtt-topic', maxCount: 1, provides: [], accepts: [] })}>+ Add {sectionLabel} Port</button>
  </div>;
}
