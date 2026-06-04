'use client';

import React from 'react';
import * as Icons from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { NodeData } from '@controlai-web/shared-types';
import { trpc } from '@/lib/trpc/client';
import { toast } from '@/components/ui/use-toast';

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
  orgId: string;
  siteGroupId: string;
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

export function NodeDetailDialog({ open, onClose, manifest, data, device, identity, orgId, siteGroupId, onEditConfig }: Props) {
  const Icon = (Icons[(manifest.visual?.iconRef ?? 'Box') as keyof typeof Icons] ?? Icons.Box) as React.ComponentType<{ className?: string }>;
  const ports = manifest.ports ?? [];
  const inputs = ports.filter((p) => p.direction === 'in' || p.direction === 'bidir');
  const outputs = ports.filter((p) => p.direction === 'out' || p.direction === 'bidir');
  const config = (data.config ?? {}) as Record<string, unknown>;
  const configEntries = Object.entries(config);
  const fieldDefs = manifest.configSchema?.fields ?? [];
  const labelFor = (k: string) => fieldDefs.find((f) => f.name === k)?.label ?? k;

  const isUnregistered = device?.registrationState === 'UNREGISTERED';

  const utils = trpc.useUtils();
  const matchesQuery = trpc.incomingDevice.listMatchesForNode.useQuery(
    { orgId, siteGroupId, deviceKey: device?.deviceKey ?? '' },
    { enabled: open && isUnregistered && Boolean(device?.deviceKey) },
  );

  const [assigningId, setAssigningId] = React.useState<string | null>(null);
  const assignMutation = trpc.incomingDevice.assignToNode.useMutation({
    onSuccess: () => {
      void utils.device.list.invalidate();
      void utils.incomingDevice.listForSiteGroup.invalidate();
      void utils.incomingDevice.listMatchesForNode.invalidate();
      toast({ title: 'Device assigned successfully.', description: 'The node is now registered and bound to the discovered device.' });
      onClose();
    },
    onSettled: () => setAssigningId(null),
  });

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
          {/* Assign device — only shown for UNREGISTERED nodes */}
          {isUnregistered && device?.deviceKey && (
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground flex items-center gap-1.5">
                <Icons.Link className="h-3.5 w-3.5" />
                Assign device
              </h3>
              {matchesQuery.isLoading ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground py-3">
                  <Icons.Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Scanning for matching devices…</span>
                </div>
              ) : matchesQuery.isError ? (
                <div className="flex items-center gap-2 text-xs text-destructive py-2">
                  <Icons.AlertCircle className="h-3.5 w-3.5" />
                  <span>Failed to load discovered devices.</span>
                </div>
              ) : matchesQuery.data && matchesQuery.data.length > 0 ? (
                <div className="space-y-2">
                  {matchesQuery.data.map((match) => {
                    const isAssigning = assigningId === match.id && assignMutation.isPending;
                    const lastSeen = match.lastSeenAt ? new Date(match.lastSeenAt) : null;
                    const secondsAgo = lastSeen ? Math.max(0, Math.round((Date.now() - lastSeen.getTime()) / 1000)) : null;
                    const relTime = secondsAgo === null ? '—' : secondsAgo < 60 ? `${secondsAgo}s ago` : secondsAgo < 3600 ? `${Math.floor(secondsAgo / 60)}m ago` : `${Math.floor(secondsAgo / 3600)}h ago`;
                    return (
                      <div key={match.id} className="flex items-center justify-between gap-3 rounded border bg-card px-3 py-2">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-semibold truncate">{match.hwid}</span>
                            {match.firmwareTypeCode ? (
                              <Badge variant="secondary" className="text-[10px] font-mono shrink-0">{match.firmwareTypeCode}</Badge>
                            ) : null}
                          </div>
                          <div className="mt-0.5 text-[10px] text-muted-foreground">
                            Last seen: {relTime}
                            {match.lastTopic ? <span className="ml-2 font-mono truncate max-w-[160px] inline-block align-bottom">{match.lastTopic}</span> : null}
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isAssigning || assignMutation.isPending}
                          onClick={() => {
                            setAssigningId(match.id);
                            assignMutation.mutate({ orgId, deviceKey: device.deviceKey, incomingId: match.id });
                          }}
                          className="shrink-0"
                        >
                          {isAssigning ? <Icons.Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Icons.Link className="h-3.5 w-3.5 mr-1" />}
                          Assign
                        </Button>
                      </div>
                    );
                  })}
                  {assignMutation.isError ? (
                    <div className="flex items-center gap-2 text-xs text-destructive mt-1">
                      <Icons.AlertCircle className="h-3.5 w-3.5" />
                      <span>{(assignMutation.error as { message?: string })?.message ?? 'Assignment failed.'}</span>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground rounded border bg-muted/30 px-3 py-3 leading-relaxed">
                  No matching discovered devices yet — power on the hardware so it announces itself.
                </p>
              )}
            </section>
          )}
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
