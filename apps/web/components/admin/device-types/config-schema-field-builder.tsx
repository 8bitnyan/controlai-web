'use client';

import React, { useState } from 'react';

type Field = { name: string; label: string; type: string; required?: boolean; min?: number; max?: number; options?: string[]; default?: unknown };

export function ConfigSchemaFieldBuilder({ value, onChange }: { value?: any; onChange: (v: any) => void }) {
  const [fields, setFields] = useState<Field[]>([]);
  const sync = (next: Field[]) => {
    setFields(next);
    const properties: Record<string, any> = {};
    for (const f of next) {
      properties[f.name] = { type: f.type === 'tags' || f.type === 'multi-select' ? 'array' : f.type, title: f.label, default: f.default, minimum: f.min, maximum: f.max, enum: f.options };
    }
    onChange({ type: 'object', properties, required: next.filter((f) => f.required).map((f) => f.name) });
  };
  return <div>
    {fields.map((f, i) => <div key={`${f.name}-${i}`}>
      <input aria-label={`name-${i}`} value={f.name} onChange={(e) => sync(fields.map((x, idx) => idx === i ? { ...x, name: e.target.value } : x))} />
      <input aria-label={`label-${i}`} value={f.label} onChange={(e) => sync(fields.map((x, idx) => idx === i ? { ...x, label: e.target.value } : x))} />
      <select aria-label={`type-${i}`} value={f.type} onChange={(e) => sync(fields.map((x, idx) => idx === i ? { ...x, type: e.target.value } : x))}><option>string</option><option>number</option><option>enum</option><option>boolean</option><option>tags</option><option>multi-select</option></select>
      <button type="button" onClick={() => sync(fields.filter((_, idx) => idx !== i))}>Delete</button>
      <button type="button" onClick={() => i > 0 && sync(fields.map((item, idx) => {
        if (idx === i - 1) return fields[i]!;
        if (idx === i) return fields[i - 1]!;
        return item;
      }))}>Up</button>
    </div>)}
    <button type="button" onClick={() => sync([...fields, { name: `field${fields.length + 1}`, label: 'Field', type: 'string' }])}>Add Field</button>
    <pre>{JSON.stringify(value ?? {}, null, 2)}</pre>
  </div>;
}
