'use client';

import * as React from 'react';
import { Plus, MoreHorizontal, Pencil, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useDashboardStore } from '@/stores/dashboard-store';

// ─── Props ────────────────────────────────────────────────────────────────────

export interface TabBarProps {
  /** Override the store's editMode for external read-only contexts (e.g. viewer role). */
  isReadOnly?: boolean;
  className?: string;
}

// ─── Single Tab Item ──────────────────────────────────────────────────────────

interface TabItemProps {
  tabId: string;
  name: string;
  isActive: boolean;
  isOnly: boolean;
  isEditing: boolean;
  onSelect: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onMoveLeft: () => void;
  onMoveRight: () => void;
  canMoveLeft: boolean;
  canMoveRight: boolean;
}

function TabItem({
  tabId: _tabId,
  name,
  isActive,
  isOnly,
  isEditing,
  onSelect,
  onRename,
  onDelete,
  onMoveLeft,
  onMoveRight,
  canMoveLeft,
  canMoveRight,
}: TabItemProps) {
  const [renaming, setRenaming] = React.useState(false);
  const [draft, setDraft] = React.useState(name);
  const inputRef = React.useRef<HTMLInputElement>(null);

  function startRename() {
    setDraft(name);
    setRenaming(true);
  }

  React.useEffect(() => {
    if (renaming) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [renaming]);

  function commitRename() {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== name) {
      onRename(trimmed);
    }
    setRenaming(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      commitRename();
    } else if (e.key === 'Escape') {
      setRenaming(false);
    }
  }

  return (
    <div
      role="tab"
      aria-selected={isActive}
      className={cn(
        'group relative flex h-9 shrink-0 items-center gap-1 rounded-md px-3 text-sm font-medium transition-colors',
        isActive
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
      )}
    >
      {renaming ? (
        <Input
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitRename}
          onKeyDown={handleKeyDown}
          className="h-6 w-28 px-1 py-0 text-sm"
          aria-label="Rename tab"
        />
      ) : (
        <button
          type="button"
          onClick={onSelect}
          className="max-w-[160px] truncate focus:outline-none"
        >
          {name}
        </button>
      )}

      {isEditing && !renaming && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                'h-5 w-5 opacity-0 transition-opacity group-hover:opacity-100',
                isActive && 'opacity-100',
              )}
              aria-label={`Tab options for ${name}`}
            >
              <MoreHorizontal className="h-3 w-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={4}>
            <DropdownMenuItem onClick={startRename}>
              <Pencil className="mr-2 h-3.5 w-3.5" />
              Rename
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onMoveLeft} disabled={!canMoveLeft}>
              <ChevronLeft className="mr-2 h-3.5 w-3.5" />
              Move left
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onMoveRight} disabled={!canMoveRight}>
              <ChevronRight className="mr-2 h-3.5 w-3.5" />
              Move right
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onDelete}
              disabled={isOnly}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="mr-2 h-3.5 w-3.5" />
              Delete tab
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

// ─── Tab Bar ──────────────────────────────────────────────────────────────────

export function TabBar({ isReadOnly = false, className }: TabBarProps) {
  const tabs = useDashboardStore((s) => s.tabs);
  const activeTabId = useDashboardStore((s) => s.activeTabId);
  const editMode = useDashboardStore((s) => s.editMode);
  const setActiveTab = useDashboardStore((s) => s.setActiveTab);
  const addTab = useDashboardStore((s) => s.addTab);
  const renameTab = useDashboardStore((s) => s.renameTab);
  const deleteTab = useDashboardStore((s) => s.deleteTab);
  const reorderTabs = useDashboardStore((s) => s.reorderTabs);

  const showMutatingControls = !isReadOnly && editMode;
  const isOnly = tabs.length <= 1;

  function moveTab(tabId: string, direction: -1 | 1) {
    const orderedIds = tabs.map((t) => t.id);
    const idx = orderedIds.indexOf(tabId);
    if (idx === -1) return;
    const target = idx + direction;
    if (target < 0 || target >= orderedIds.length) return;
    const next = [...orderedIds];
    [next[idx], next[target]] = [next[target]!, next[idx]!];
    reorderTabs(next);
  }

  return (
    <div
      role="tablist"
      aria-label="Dashboard tabs"
      className={cn(
        'flex h-10 items-center gap-1 overflow-x-auto rounded-lg bg-muted p-1',
        className,
      )}
    >
      {tabs.map((tab, idx) => (
        <TabItem
          key={tab.id}
          tabId={tab.id}
          name={tab.name}
          isActive={tab.id === activeTabId}
          isOnly={isOnly}
          isEditing={showMutatingControls}
          onSelect={() => setActiveTab(tab.id)}
          onRename={(name) => renameTab(tab.id, name)}
          onDelete={() => deleteTab(tab.id)}
          onMoveLeft={() => moveTab(tab.id, -1)}
          onMoveRight={() => moveTab(tab.id, 1)}
          canMoveLeft={idx > 0}
          canMoveRight={idx < tabs.length - 1}
        />
      ))}

      {showMutatingControls && (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => addTab()}
          className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
          aria-label="Add tab"
        >
          <Plus className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

export default TabBar;
