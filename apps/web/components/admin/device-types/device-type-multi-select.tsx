'use client';

import React, { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { trpc } from '@/lib/trpc/client';

type Props = {
  value: string[];
  onChange: (next: string[]) => void;
  excludeId?: string;
  placeholder?: string;
};

export function DeviceTypeMultiSelect({
  value,
  onChange,
  excludeId,
  placeholder = 'Pick device type…',
}: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { data: list, isLoading } = trpc.deviceType.list.useQuery({ take: 200, skip: 0 });

  const options = useMemo(() => {
    const items = (Array.isArray(list) ? list : (list as any)?.items ?? []) as Array<{ id: string; displayName: string; category: string }>;
    return items.filter((t) => t.id !== excludeId);
  }, [list, excludeId]);

  const byId = useMemo(() => {
    const m = new Map<string, { id: string; displayName: string; category: string }>();
    for (const opt of options) m.set(opt.id, opt);
    return m;
  }, [options]);

  const remove = (id: string) => onChange(value.filter((t) => t !== id));
  const add = (id: string) => {
    if (value.includes(id)) return;
    onChange([...value, id]);
    setSearch('');
  };

  const trimmed = search.trim().toLowerCase();
  const filtered = options.filter(
    (t) =>
      !value.includes(t.id) &&
      (t.id.toLowerCase().includes(trimmed) ||
        t.displayName.toLowerCase().includes(trimmed) ||
        t.category.toLowerCase().includes(trimmed)),
  );

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((id) => {
            const opt = byId.get(id);
            return (
              <Badge key={id} variant="secondary" className="gap-1 pr-1 font-mono text-xs">
                <span>{opt?.displayName ?? id}</span>
                {opt && (
                  <span className="text-muted-foreground/80">· {opt.category}</span>
                )}
                <button
                  type="button"
                  onClick={() => remove(id)}
                  className="-mr-0.5 ml-0.5 rounded-full p-0.5 hover:bg-muted-foreground/20"
                  aria-label={`Remove ${id}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            );
          })}
        </div>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-md border border-dashed bg-background px-2.5 text-xs text-muted-foreground hover:bg-muted/50"
          >
            <Plus className="h-3.5 w-3.5" />
            {placeholder}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-0" align="start">
          <Command>
            <CommandInput
              placeholder="Search by name, id, category…"
              value={search}
              onValueChange={setSearch}
            />
            <CommandList>
              {isLoading && <div className="p-2 text-xs text-muted-foreground">Loading…</div>}
              {!isLoading && <CommandEmpty>No matching device type.</CommandEmpty>}
              <CommandGroup heading="Device types">
                {filtered.map((opt) => (
                  <CommandItem
                    key={opt.id}
                    onSelect={() => {
                      add(opt.id);
                      setOpen(false);
                    }}
                    className="flex flex-col items-start gap-0.5"
                  >
                    <span className="text-sm font-medium">{opt.displayName}</span>
                    <span className="text-[10px] font-mono text-muted-foreground">
                      {opt.id} · {opt.category}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
