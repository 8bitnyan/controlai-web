'use client';

import React from 'react';
import * as Lucide from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

const ICONS = [
  'Cpu', 'Server', 'Router', 'Wifi', 'Bluetooth', 'Radio',
  'Gauge', 'Activity', 'Thermometer', 'Droplets', 'Wind', 'Sun', 'Flame',
  'Zap', 'Battery', 'Plug', 'Power',
  'Cable', 'Network', 'Antenna', 'Signal', 'Satellite',
  'Database', 'HardDrive', 'CircuitBoard', 'Microchip',
  'Box', 'Boxes', 'Container', 'Package',
  'Building', 'Building2', 'Factory', 'Warehouse', 'Home',
  'MapPin', 'Map', 'Globe',
  'Settings', 'Settings2', 'Wrench', 'Cog',
  'AlertTriangle', 'AlertOctagon', 'Bell', 'ShieldCheck', 'Lock',
  'Eye', 'Camera', 'Speaker', 'Mic',
  'Lightbulb', 'Sparkles',
  'Move', 'Move3d', 'Compass', 'Crosshair',
  'BarChart', 'BarChart3', 'LineChart', 'PieChart', 'TrendingUp',
  'Cloud', 'CloudUpload', 'CloudDownload',
  'Send', 'Inbox', 'MessageSquare',
  'Layers', 'Workflow', 'GitBranch',
  'Truck', 'Hammer', 'Drill',
  'Waves', 'Vibrate', 'Bolt', 'Magnet',
] as const;

function getIconComponent(name: string) {
  return (Lucide as unknown as Record<string, React.ComponentType<{ size?: number; className?: string }>>)[name] ?? Lucide.HelpCircle;
}

export default function IconPicker({ value, onChange, className }: { value: string; onChange: (name: string) => void; className?: string }) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const iconNames = React.useMemo(() => {
    const known = [...ICONS] as string[];
    if (value && !known.includes(value)) known.unshift(value);
    const lower = query.trim().toLowerCase();
    if (!lower) return known;
    return known.filter((name) => name.toLowerCase().includes(lower));
  }, [query, value]);

  const SelectedIcon = getIconComponent(value || 'Cpu');

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className={cn('w-full justify-start gap-2', className)}>
          <SelectedIcon size={18} className="shrink-0" />
          <span className="truncate">{value || 'Cpu'}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[420px] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Search icons..." value={query} onValueChange={setQuery} />
          <CommandList>
            {iconNames.length === 0 ? (
              <CommandEmpty>No icons found</CommandEmpty>
            ) : (
              <div className="grid grid-cols-8 gap-2 max-h-[320px] overflow-y-auto p-2">
                {iconNames.map((name) => {
                  const IconComponent = getIconComponent(name);
                  const isSelected = name === value;
                  return (
                    <button
                      key={name}
                      type="button"
                      title={name}
                      aria-label={name}
                      onClick={() => {
                        onChange(name);
                        setOpen(false);
                      }}
                      className={cn('flex h-9 w-9 items-center justify-center rounded-md border border-border hover:bg-accent', isSelected && 'bg-accent ring-2 ring-ring')}
                    >
                      <IconComponent size={20} />
                    </button>
                  );
                })}
              </div>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
