'use client';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { WIDGET_DEFINITIONS } from '@controlai-web/shared-types';
import type { WidgetType } from '@controlai-web/shared-types';
import { getWidgetIcon } from '@/components/dashboard/widget-registry';

export interface AddWidgetDialogProps {
  /** Controlled open state — grid/parent owns this. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Called with the selected WidgetType when the user picks a palette entry.
   * The grid/store is responsible for constructing the full widget from registry
   * defaults (addWidget). This component never calls addWidget directly.
   */
  onAdd: (type: WidgetType) => void;
}

/**
 * Palette dialog that lists all available widget types from WIDGET_DEFINITIONS
 * (single source of truth — no hardcoded list).  Selecting an entry emits the
 * WidgetType via `onAdd` and closes the dialog.
 */
export function AddWidgetDialog({ open, onOpenChange, onAdd }: AddWidgetDialogProps) {
  function handleSelect(type: WidgetType) {
    onAdd(type);
    onOpenChange(false);
  }

  const widgetTypes = Object.keys(WIDGET_DEFINITIONS) as WidgetType[];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add Widget</DialogTitle>
          <DialogDescription className="text-muted-foreground text-sm">
            Select a widget type to add to this tab.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {widgetTypes.map((type) => {
            const def = WIDGET_DEFINITIONS[type];
            const Icon = getWidgetIcon(type);
            const { w, h } = def.defaultSize;

            return (
              <button
                key={type}
                onClick={() => handleSelect(type)}
                className={cn(
                  'flex items-start gap-3 rounded-lg border border-border p-3 text-left',
                  'hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2',
                  'focus-visible:ring-ring transition-colors',
                )}
              >
                <span className="mt-0.5 shrink-0 text-muted-foreground">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-foreground">{def.label}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                    {def.description}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground/70">
                    Default: {w}&times;{h}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
