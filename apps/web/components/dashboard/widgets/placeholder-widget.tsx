'use client';

import { Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { WidgetComponentProps } from '../widget-types';

/**
 * Rendered when a widget has not yet been configured (empty bindings / rules).
 * Shows a dashed border inset with a "Configure Widget" call-to-action.
 */
export function PlaceholderWidget({ onOpenSettings }: WidgetComponentProps) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-md border border-dashed border-border p-4 text-center">
      <Settings className="h-8 w-8 text-muted-foreground opacity-50" />
      <p className="text-sm text-muted-foreground">
        This widget is not yet configured.
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={onOpenSettings}
        className="gap-1.5"
      >
        <Settings className="h-3.5 w-3.5" />
        Configure Widget
      </Button>
    </div>
  );
}

export default PlaceholderWidget;
