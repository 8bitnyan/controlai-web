'use client';

import React, { useMemo, useState } from 'react';
import { Plus, X, Lock } from 'lucide-react';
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { trpc } from '@/lib/trpc/client';

type Props = {
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
  reservedTags?: string[];
};

const TAG_RE = /^[a-z][a-z0-9-]*$/;
const DEFAULT_RESERVED = ['mqtt-stream', 'metric-stream', 'rs485-uplink'];

const TAG_PALETTE: Record<string, { bg: string; fg: string; ring: string }> = {
  'mqtt-stream':    { bg: 'bg-indigo-50',  fg: 'text-indigo-700',  ring: 'ring-indigo-200' },
  'metric-stream':  { bg: 'bg-emerald-50', fg: 'text-emerald-700', ring: 'ring-emerald-200' },
  'rs485-uplink':   { bg: 'bg-amber-50',   fg: 'text-amber-700',   ring: 'ring-amber-200' },
  'analog-uplink':  { bg: 'bg-cyan-50',    fg: 'text-cyan-700',    ring: 'ring-cyan-200' },
  'lorawan-uplink': { bg: 'bg-violet-50',  fg: 'text-violet-700',  ring: 'ring-violet-200' },
};

function paletteFor(tag: string) {
  return TAG_PALETTE[tag] ?? { bg: 'bg-slate-50', fg: 'text-slate-700', ring: 'ring-slate-200' };
}

export function TagChipInput({
  value,
  onChange,
  placeholder = 'Pick a tag…',
  disabled,
  reservedTags = DEFAULT_RESERVED,
}: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { data: knownTags = [], isLoading } = trpc.deviceType.allKnownTags.useQuery();

  const allOptions = useMemo(() => {
    const merged = new Set<string>([...reservedTags, ...knownTags]);
    return Array.from(merged).sort();
  }, [knownTags, reservedTags]);

  const remove = (tag: string) => onChange(value.filter((t) => t !== tag));
  const add = (raw: string) => {
    const tag = raw.trim().toLowerCase();
    if (!tag) return;
    if (!TAG_RE.test(tag)) return;
    if (value.includes(tag)) return;
    onChange([...value, tag]);
    setSearch('');
  };

  const trimmedSearch = search.trim().toLowerCase();
  const customMatchesPattern = trimmedSearch && TAG_RE.test(trimmedSearch);
  const customIsNew = customMatchesPattern && !allOptions.includes(trimmedSearch) && !value.includes(trimmedSearch);

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          <TooltipProvider>
            {value.map((tag) => {
              const palette = paletteFor(tag);
              const isReserved = reservedTags.includes(tag);
              const chip = (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs ring-1 ${palette.bg} ${palette.fg} ${palette.ring}`}
                >
                  {isReserved && <Lock className="h-3 w-3 opacity-70" />}
                  {tag}
                  <button
                    type="button"
                    onClick={() => remove(tag)}
                    className="-mr-0.5 ml-0.5 rounded-full p-0.5 hover:bg-black/10"
                    aria-label={`Remove ${tag}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
              return isReserved ? (
                <Tooltip key={tag}>
                  <TooltipTrigger asChild>{chip}</TooltipTrigger>
                  <TooltipContent>Reserved pipeline tag</TooltipContent>
                </Tooltip>
              ) : (
                <React.Fragment key={tag}>{chip}</React.Fragment>
              );
            })}
          </TooltipProvider>
        </div>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-dashed bg-background px-2.5 text-xs text-muted-foreground hover:bg-muted/50 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {placeholder}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-0" align="start">
          <Command>
            <CommandInput
              placeholder="Search or type new tag…"
              value={search}
              onValueChange={setSearch}
            />
            <CommandList>
              {isLoading && <div className="p-2 text-xs text-muted-foreground">Loading…</div>}
              {!isLoading && <CommandEmpty>No matching tag.</CommandEmpty>}
              <CommandGroup heading="Reserved">
                {reservedTags
                  .filter((t) => !value.includes(t) && t.includes(trimmedSearch))
                  .map((t) => {
                    const p = paletteFor(t);
                    return (
                      <CommandItem
                        key={t}
                        onSelect={() => {
                          add(t);
                          setOpen(false);
                        }}
                        className="gap-2 font-mono text-xs"
                      >
                        <span className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-full ${p.bg} ring-1 ${p.ring}`}>
                          <Lock className="h-2.5 w-2.5 opacity-70" />
                        </span>
                        <span className={p.fg}>{t}</span>
                      </CommandItem>
                    );
                  })}
              </CommandGroup>
              <CommandGroup heading="Known tags">
                {allOptions
                  .filter(
                    (t) =>
                      !reservedTags.includes(t) &&
                      !value.includes(t) &&
                      t.includes(trimmedSearch),
                  )
                  .map((t) => {
                    const p = paletteFor(t);
                    return (
                      <CommandItem
                        key={t}
                        onSelect={() => {
                          add(t);
                          setOpen(false);
                        }}
                        className="gap-2 font-mono text-xs"
                      >
                        <span className={`inline-block h-2 w-2 rounded-full ${p.bg.replace('-50', '-400')}`} />
                        <span className={p.fg}>{t}</span>
                      </CommandItem>
                    );
                  })}
              </CommandGroup>
              {customIsNew && (
                <CommandGroup heading="Add new">
                  <CommandItem
                    onSelect={() => {
                      add(trimmedSearch);
                      setOpen(false);
                    }}
                    className="gap-2 font-mono text-xs"
                  >
                    <Plus className="h-3 w-3" />
                    Create &quot;{trimmedSearch}&quot;
                  </CommandItem>
                </CommandGroup>
              )}
              {trimmedSearch && !customMatchesPattern && (
                <div className="p-2 text-xs text-destructive">
                  Tag must be kebab-case (lowercase letters, digits, hyphens; start with letter).
                </div>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
