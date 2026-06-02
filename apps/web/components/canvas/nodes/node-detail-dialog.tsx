'use client';

import React from 'react';
import * as Icons from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { NodeData } from '@controlai-web/shared-types';

type RawPort = {
  id: string;
  direction: 'in' | 'out' | 'bidir';
  portType?: string;
  provides?: string[];
  accepts?: string[];
  count?: number;
  bundleSize?: number;
  maxCount?: number;
};

type Manifest = {
  id: string;
  displayName: string;
  manufacturer?: string;
  model?: string;
  category: string;
  version?: string;
  ports?: RawPort[];
  configSchema?: { fields?: Array<{ name: string; label?: string; type: string }> };
  visual?: { iconRef?: string; accentColor?: string };
};

type Device = { deviceKey: string; realUuid?: string | null; registrationState: string } | null | undefined;

interface Props {
  open: boolean;
  onClose: () => void;
  nodeId: string;
  manifest: Manifest;
  data: NodeData & { config?: Record<string, unknown>; deviceTypeId?: string; deviceTypeVersion?: string; label?: string };
  device: Device;
  identity: string | null;
  onEditConfig: () => void;
}

function PortRow({ port }: { port: RawPort }) {
  const count = port.count ?? 1;
  const bundleSize = port.bundleSize ?? 1;
  const tags = Array.from(new Set([...(port.provides ?? []), ...(port.accepts ?? [])]));
  return (
    <div className="flex items-start justify-between gap-3 rounded border bg-card px-3 py-2 text-sm">
      <div className="flex-1">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold">{port.id}</span>
          {count > 1 ? <Badge variant="secondary" className="text-[10px]">× {count}</Badge> : null}
          {bundleSize > 1 ? <Badge variant="outline" className="text-[10px]">bundle×{bundleSize}</Badge> : null}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {port.portType ?? 'unspecified'} · max {port.maxCount ?? '—'}
        </div>
        {tags.length > 0 ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {tags.map((t) => (
              <Badge key={t} variant="outline" className="text-[10px] font-normal">
                {t}
              </Badge>
            ))}
          </div>
        ) : null}
      </div>
      <Badge className="text-[10px] uppercase">{port.direction}</Badge>
    </div>
  );
}

export function NodeDetailDialog({ open, onClose, manifest, data, device, identity, onEditConfig }: Props) {
  const Icon = (Icons[(manifest.visual?.iconRef ?? 'Box') as keyof typeof Icons] ?? Icons.Box) as React.ComponentType<{ className?: string }>;
  const ports = manifest.ports ?? [];
  const inputs = ports.filter((p) => p.direction === 'in' || p.direction === 'bidir');
  const outputs = ports.filter((p) => p.direction === 'out' || p.direction === 'bidir');
  const config = (data.config ?? {}) as Record<string, unknown>;
  const configEntries = Object.entries(config);
  const fieldDefs = manifest.configSchema?.fields ?? [];
  const labelFor = (k: string) => fieldDefs.find((f) => f.name === k)?.label ?? k;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Icon className="h-5 w-5" />
            <span>{manifest.displayName}</span>
            {manifest.version ? <Badge variant="secondary" className="text-[10px]">v{manifest.version}</Badge> : null}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 text-sm">
          {/* Identity */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Identity</h3>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded border bg-card px-3 py-2">
              <div className="text-xs text-muted-foreground">Type ID</div>
              <div className="font-mono text-xs">{manifest.id}</div>
              <div className="text-xs text-muted-foreground">Manufacturer</div>
              <div className="text-xs">{manifest.manufacturer ?? '—'}</div>
              <div className="text-xs text-muted-foreground">Model</div>
              <div className="text-xs">{manifest.model ?? '—'}</div>
              <div className="text-xs text-muted-foreground">Category</div>
              <div className="text-xs">{manifest.category}</div>
              {data.label ? (
                <>
                  <div className="text-xs text-muted-foreground">Label</div>
                  <div className="text-xs">{data.label}</div>
                </>
              ) : null}
              {device ? (
                <>
                  <div className="text-xs text-muted-foreground">Registration</div>
                  <div className="text-xs">{device.registrationState}</div>
                  <div className="text-xs text-muted-foreground">Identity</div>
                  <div className="font-mono text-xs">{identity ?? '—'}</div>
                  <div className="text-xs text-muted-foreground">Device Key</div>
                  <div className="font-mono text-xs">{device.deviceKey}</div>
                </>
              ) : null}
            </div>
          </section>

          {/* Inputs */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
              Inputs <span className="text-muted-foreground/60">({inputs.length})</span>
            </h3>
            {inputs.length === 0 ? (
              <p className="text-xs text-muted-foreground">No input ports.</p>
            ) : (
              <div className="space-y-1.5">
                {inputs.map((p) => (
                  <PortRow key={`in-${p.id}`} port={p} />
                ))}
              </div>
            )}
          </section>

          {/* Outputs */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
              Outputs <span className="text-muted-foreground/60">({outputs.length})</span>
            </h3>
            {outputs.length === 0 ? (
              <p className="text-xs text-muted-foreground">No output ports.</p>
            ) : (
              <div className="space-y-1.5">
                {outputs.map((p) => (
                  <PortRow key={`out-${p.id}`} port={p} />
                ))}
              </div>
            )}
          </section>

          {/* Configured Settings */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Configured Settings</h3>
            {configEntries.length === 0 ? (
              <p className="text-xs text-muted-foreground">No settings configured yet.</p>
            ) : (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded border bg-card px-3 py-2">
                {configEntries.map(([k, v]) => (
                  <React.Fragment key={k}>
                    <div className="text-xs text-muted-foreground">{labelFor(k)}</div>
                    <div className="text-xs font-mono break-all">{Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v)}</div>
                  </React.Fragment>
                ))}
              </div>
            )}
          </section>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button onClick={onEditConfig}>Edit Settings</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
