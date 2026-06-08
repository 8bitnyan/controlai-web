'use client';

import React, { useState } from 'react';
import { useFieldArray, useFormContext } from 'react-hook-form';

type Direction = 'in' | 'out' | 'bidir';

function nextDefaultId(direction: Direction, ids: string[]) {
  const base = direction === 'in' ? 'input' : direction === 'out' ? 'output' : 'bidir';
  let index = 1;
  while (ids.includes(`${base}-${index}`)) index += 1;
  return `${base}-${index}`;
}

export function PortRowEditor({ name = 'ports', direction, edgeCount }: { name?: 'ports'; direction: Direction; edgeCount?: (portId: string) => number }) {
  const { control, register, watch } = useFormContext<any>();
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
        {collapsed ? null : <div className="space-y-2">
          <input aria-label={`id-${i}`} placeholder="sensor-input" {...register(`${name}.${i}.id`)} className="w-full rounded border px-2 py-1" />
          {!/^[a-z][a-z0-9-]*$/.test(id || 'a') ? <p className="text-xs text-destructive">Invalid id</p> : null}
          {dup ? <p className="text-xs text-destructive">Duplicate id</p> : null}

          <div>
            <p className="mb-1 text-xs text-muted-foreground">Physical count <span className="text-muted-foreground/60">(× handles)</span></p>
            <input aria-label={`count-${i}`} type="number" min={1} max={64} className="w-full rounded border px-2 py-1" placeholder="1" {...register(`${name}.${i}.count`, { valueAsNumber: true, setValueAs: (v) => (v === '' || Number.isNaN(v) ? undefined : Number(v)) })} />
            <p className="mt-0.5 text-[10px] text-muted-foreground">e.g. 8 for a board with 8 RS485 connectors</p>
          </div>

          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">Advanced</summary>
            <div className="mt-2 space-y-2">
              <div>
                <p className="mb-1 text-xs text-muted-foreground">연결 용량 (maxCount) <span className="text-muted-foreground/60">이 포트가 수용하는 최대 연결 수 (예: 게이트웨이의 RS485 센서 수)</span></p>
                <input aria-label={`maxCount-${i}`} type="number" min={1} className="w-full rounded border px-2 py-1" {...register(`${name}.${i}.maxCount`, { valueAsNumber: true })} />
              </div>
            </div>
          </details>
        </div>}
      </div>;
    })}
    <button type="button" onClick={() => append({ id: nextDefaultId(direction, fields.map((_, idx) => watch(`${name}.${idx}.id`) ?? '')), direction, portType: 'rs485-bus', maxCount: 1, provides: [], accepts: [] })}>+ Add {sectionLabel} Port</button>
  </div>;
}
