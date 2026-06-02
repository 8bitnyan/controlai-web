'use client';

import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

type BreakingIssue = { kind: string; portId?: string };

const kindLabel: Record<string, string> = {
  port_removed: 'was removed',
  direction_flipped: 'direction changed',
  accepts_narrowed: 'accepts tags were narrowed',
  provides_narrowed: 'provides tags were narrowed',
  capacity_reduced: 'capacity was reduced',
  category_changed: 'category changed',
};

export function BreakingChangeModal({ open, issues, onClose, onConfirm }: { open: boolean; issues: BreakingIssue[]; onClose: () => void; onConfirm: (changeNote: string) => Promise<void> | void }) {
  const [ack, setAck] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const canConfirm = useMemo(() => ack && note.trim().length > 0 && !saving, [ack, note, saving]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Breaking change confirmation required</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <ul className="list-disc space-y-4 pl-5 text-sm">
            {issues.map((issue, i) => (
              <li key={`${issue.kind}-${issue.portId ?? i}`}><span className="font-medium">{kindLabel[issue.kind] ?? issue.kind}</span> — Port <code>{issue.portId ?? '-'}</code></li>
            ))}
          </ul>
          <div className="space-y-2">
            <Label htmlFor="change-note">Change note</Label>
            <textarea id="change-note" className="min-h-24 w-full rounded-md border bg-background p-2 text-sm" value={note} onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNote(e.target.value)} />
          </div>
          <div className="flex items-center gap-2">
            <input id="ack" type="checkbox" checked={ack} onChange={(v: React.ChangeEvent<HTMLInputElement>) => setAck(v.target.checked)} />
            <Label htmlFor="ack">I understand</Label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button
            disabled={!canConfirm}
            onClick={async () => {
              setSaving(true);
              try {
                await onConfirm(note.trim());
              } finally {
                setSaving(false);
              }
            }}
          >
            Confirm Breaking Change
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
