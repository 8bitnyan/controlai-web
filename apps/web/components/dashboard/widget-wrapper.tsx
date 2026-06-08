'use client';

import { GripVertical, Settings, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';

interface WidgetWrapperProps {
  title: string;
  onRemove?: () => void;
  onOpenSettings?: () => void;
  isReadOnly?: boolean;
  isEditing?: boolean;
  isLoading?: boolean;
  children: React.ReactNode;
  className?: string;
}

export function WidgetWrapper({
  title,
  onRemove,
  onOpenSettings,
  isReadOnly = false,
  isEditing = false,
  isLoading = false,
  children,
  className,
}: WidgetWrapperProps) {
  const showControls = !isReadOnly && isEditing;

  return (
    <div
      className={cn(
        'flex h-full flex-col overflow-hidden rounded-lg border bg-background shadow-sm',
        className,
      )}
      role="region"
      aria-label={title}
    >
      {/* Header */}
      <div
        className={cn(
          'flex items-center gap-1 border-b px-2 py-2',
          showControls && 'drag-handle cursor-grab active:cursor-grabbing',
        )}
      >
        {showControls && (
          <GripVertical
            className="h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
        )}

        <span className="flex-1 truncate px-1 text-sm font-medium">
          {title}
        </span>

        {showControls && (
          <>
            {onOpenSettings && (
              <button
                onClick={onOpenSettings}
                className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label={`Configure ${title} widget`}
              >
                <Settings className="h-4 w-4" />
              </button>
            )}
            {onRemove && (
              <button
                onClick={onRemove}
                className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label={`Remove ${title} widget`}
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden p-3">
        {isLoading ? (
          <div className="flex h-full flex-col gap-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="flex-1 w-full" />
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
