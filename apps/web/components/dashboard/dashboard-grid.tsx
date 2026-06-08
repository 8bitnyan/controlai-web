'use client';

import { useEffect, useCallback, useRef, useState, useMemo } from 'react';
import { ResponsiveGridLayout } from 'react-grid-layout';
import type { Layout, LayoutItem, ResponsiveLayouts } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import { Edit2, PenLine, Plus, LayoutDashboard } from 'lucide-react';

import { trpc } from '@/lib/trpc/client';
import { useDashboardStore } from '@/stores/dashboard-store';
import type { DashboardWidget, WidgetLayouts, SaveExecutor, LoadPayload } from '@/stores/dashboard-store';
import { WIDGET_DEFINITIONS } from '@controlai-web/shared-types';
import type { WidgetType, WidgetConfig } from '@controlai-web/shared-types';

import { Button } from '@/components/ui/button';
import { TabBar } from '@/components/dashboard/tab-bar';
import { WidgetWrapper } from '@/components/dashboard/widget-wrapper';
import { WidgetRenderer } from '@/components/dashboard/widget-renderer';
import { AddWidgetDialog } from '@/components/dashboard/add-widget-dialog';
import { WidgetConfigPanel } from '@/components/dashboard/config/widget-config-panel';

// ─── Props ────────────────────────────────────────────────────────────────────

export interface DashboardGridProps {
  orgId: string;
  siteGroupId: string;
  /** Legacy prop — kept for page compatibility. Equals siteGroupId. */
  siteId?: string;
  /** Legacy prop — unused by the new widget system; kept so the page compiles. */
  instanceId?: string;
  isReadOnly?: boolean;
}

// ─── Grid constants ────────────────────────────────────────────────────────────

const BREAKPOINTS = { lg: 1200, md: 768 };
const COLS = { lg: 12, md: 6 };
const ROW_HEIGHT = 60;
const DEFAULT_GRID_WIDTH = 1200;

// ─── Helper: convert store WidgetLayouts → react-grid-layout ResponsiveLayouts ─

function widgetsToLayouts(widgets: DashboardWidget[]): ResponsiveLayouts<string> {
  const lg: LayoutItem[] = [];
  const md: LayoutItem[] = [];
  for (const w of widgets) {
    lg.push({ i: w.id, ...w.layout.lg });
    if (w.layout.md) {
      md.push({ i: w.id, ...w.layout.md });
    }
  }
  return md.length > 0 ? { lg, md } : { lg };
}

// ─── Per-tab grid panel (keep-alive; hidden via visibility) ───────────────────

interface TabGridProps {
  tab: { id: string; widgets: DashboardWidget[] };
  isActive: boolean;
  isEditing: boolean;
  isReadOnly: boolean;
  orgId: string;
  siteId: string;
  onOpenSettings: (widgetId: string) => void;
}

function TabGrid({
  tab,
  isActive,
  isEditing,
  isReadOnly,
  orgId,
  siteId,
  onOpenSettings,
}: TabGridProps) {
  const removeWidget = useDashboardStore((s) => s.removeWidget);
  const updateWidgetLayout = useDashboardStore((s) => s.updateWidgetLayout);

  const layouts = useMemo(() => widgetsToLayouts(tab.widgets), [tab.widgets]);

  const handleLayoutChange = useCallback(
    (layout: Layout, allLayouts: ResponsiveLayouts<string>) => {
      // `layout` is the current breakpoint's LayoutItem[]; use it as the lg source.
      const lgItems: readonly LayoutItem[] = allLayouts.lg ?? layout;
      const mdItems: readonly LayoutItem[] = allLayouts.md ?? [];

      for (const item of lgItems) {
        const widgetLayouts: WidgetLayouts = {
          lg: { x: item.x, y: item.y, w: item.w, h: item.h },
        };
        const mdItem = mdItems.find((l) => l.i === item.i);
        if (mdItem) {
          widgetLayouts.md = { x: mdItem.x, y: mdItem.y, w: mdItem.w, h: mdItem.h };
        }
        updateWidgetLayout(tab.id, item.i, widgetLayouts);
      }
    },
    [tab.id, updateWidgetLayout],
  );

  const children = useMemo(
    () =>
      tab.widgets.map((widget) => (
        <div key={widget.id} className="h-full">
          <WidgetWrapper
            title={widget.title}
            onRemove={isReadOnly ? undefined : () => removeWidget(tab.id, widget.id)}
            onOpenSettings={isReadOnly ? undefined : () => onOpenSettings(widget.id)}
            isReadOnly={isReadOnly}
            isEditing={isEditing}
          >
            <WidgetRenderer
              widget={widget}
              orgId={orgId}
              siteId={siteId}
              isEditing={isEditing}
              onOpenSettings={() => onOpenSettings(widget.id)}
            />
          </WidgetWrapper>
        </div>
      )),
    // Stability: only recompute when any widget data, edit flags, or callbacks change.
    [tab.widgets, isReadOnly, isEditing, orgId, siteId, removeWidget, onOpenSettings, tab.id],
  );

  if (tab.widgets.length === 0) {
    return (
      <div
        style={
          isActive
            ? {}
            : { visibility: 'hidden', position: 'absolute', pointerEvents: 'none' }
        }
      >
        {isActive && (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-16 text-center">
            <LayoutDashboard className="mb-3 h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium">No widgets yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {isReadOnly
                ? 'No widgets have been added to this tab.'
                : 'Enable edit mode and click Add Widget to get started.'}
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    // visibility:hidden + position:absolute keeps the grid mounted and measurable
    // even when the tab is not active — prevents width-zero on first activation.
    <div
      style={
        isActive
          ? {}
          : { visibility: 'hidden', position: 'absolute', pointerEvents: 'none', width: '100%' }
      }
    >
      <ResponsiveGridLayout
        className="layout"
        layouts={layouts}
        breakpoints={BREAKPOINTS}
        cols={COLS}
        rowHeight={ROW_HEIGHT}
        dragConfig={{ enabled: !isReadOnly && isEditing, handle: '.drag-handle' }}
        resizeConfig={{ enabled: !isReadOnly && isEditing }}
        onLayoutChange={handleLayoutChange}
        width={DEFAULT_GRID_WIDTH}
      >
        {children}
      </ResponsiveGridLayout>
    </div>
  );
}

// ─── DashboardGrid ────────────────────────────────────────────────────────────

export function DashboardGrid({
  orgId,
  siteGroupId,
  siteId,
  isReadOnly = false,
}: DashboardGridProps) {
  // The effective siteId for telemetry calls equals siteGroupId (same Site row).
  const effectiveSiteId = siteId ?? siteGroupId;

  // ── Store slices ──────────────────────────────────────────────────────────
  const tabs = useDashboardStore((s) => s.tabs);
  const activeTabId = useDashboardStore((s) => s.activeTabId);
  const editMode = useDashboardStore((s) => s.editMode);
  const load = useDashboardStore((s) => s.load);
  const init = useDashboardStore((s) => s.init);
  const setEditMode = useDashboardStore((s) => s.setEditMode);
  const addWidget = useDashboardStore((s) => s.addWidget);
  const updateWidgetConfig = useDashboardStore((s) => s.updateWidgetConfig);

  // ── tRPC ──────────────────────────────────────────────────────────────────
  const { data: loadData, isLoading: isLoadingDashboard } = trpc.dashboard.load.useQuery({
    orgId,
    siteGroupId,
  });

  // Narrow the save mutation to avoid TS2589 instantiation-depth errors on deep
  // Prisma return types (same pattern as the old dashboard-grid line 44–45).
  const saveMutationRaw = trpc.dashboard.save.useMutation();
  const saveExecutor = useCallback<SaveExecutor>(
    async (payload) => {
      // Cast through unknown to break the deep-inference chain on tRPC types.
      // The store builds a correctly-shaped SavePayload — runtime type is valid.
      type MutInput = Parameters<typeof saveMutationRaw.mutateAsync>[0];
      await saveMutationRaw.mutateAsync(payload as unknown as MutInput);
    },
    [saveMutationRaw],
  );

  // ── Hydrate store on load ─────────────────────────────────────────────────
  const hydrated = useRef(false);
  useEffect(() => {
    if (!loadData || hydrated.current) return;
    hydrated.current = true;

    // Wire save executor (keeps store framework-pure — no tRPC import in store).
    init(saveExecutor, { orgId, siteGroupId });
    // Cast through unknown to break tRPC's deep Prisma return-type inference.
    load(loadData as unknown as LoadPayload);
  }, [loadData, load, init, orgId, siteGroupId, saveExecutor]);

  // ── RAF re-measure on tab activation ─────────────────────────────────────
  // Dispatching a synthetic resize event lets any width-sensitive child
  // (including react-grid-layout when driven by WidthProvider) recalculate.
  // We also bump a per-tab mount key so the newly activated tab's grid fully
  // re-initialises its internal state.
  const [tabMountKeys, setTabMountKeys] = useState<Record<string, number>>({});
  const prevActiveTabId = useRef<string | null>(null);

  useEffect(() => {
    if (!activeTabId || activeTabId === prevActiveTabId.current) return;
    prevActiveTabId.current = activeTabId;

    requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
    });

    setTabMountKeys((prev) => ({
      ...prev,
      [activeTabId]: (prev[activeTabId] ?? 0) + 1,
    }));
  }, [activeTabId]);

  // ── Dialog / panel state ──────────────────────────────────────────────────
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [configPanelWidgetId, setConfigPanelWidgetId] = useState<string | null>(null);

  const configWidget = useMemo(() => {
    if (!configPanelWidgetId) return null;
    for (const tab of tabs) {
      const found = tab.widgets.find((w) => w.id === configPanelWidgetId);
      if (found) return { id: found.id, config: found.config };
    }
    return null;
  }, [tabs, configPanelWidgetId]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );

  // ── Callbacks ─────────────────────────────────────────────────────────────

  const handleAddWidget = useCallback(
    (type: WidgetType) => {
      if (!activeTabId) return;
      const def = WIDGET_DEFINITIONS[type];
      const widget: Omit<DashboardWidget, 'order'> = {
        id: crypto.randomUUID(),
        type,
        title: def.label,
        config: def.defaultConfig as WidgetConfig,
        layout: {
          lg: {
            x: 0,
            y: Infinity,
            w: def.defaultSize.w,
            h: def.defaultSize.h,
            minW: def.minSize.w,
            minH: def.minSize.h,
          },
        },
      };
      addWidget(activeTabId, widget);
    },
    [activeTabId, addWidget],
  );

  const handleOpenSettings = useCallback((widgetId: string) => {
    setConfigPanelWidgetId(widgetId);
  }, []);

  const handleConfigChange = useCallback(
    (widgetId: string, nextConfig: WidgetConfig) => {
      for (const tab of tabs) {
        if (tab.widgets.some((w) => w.id === widgetId)) {
          updateWidgetConfig(tab.id, widgetId, nextConfig);
          return;
        }
      }
    },
    [tabs, updateWidgetConfig],
  );

  // ── Render ────────────────────────────────────────────────────────────────

  if (isLoadingDashboard) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
        Loading dashboard…
      </div>
    );
  }

  const isEditing = !isReadOnly && editMode;

  return (
    <div className="flex flex-col gap-3">
      {/* ── Toolbar: tab bar + edit/add buttons ──────────────────────────────── */}
      <div className="flex items-center justify-between gap-2">
        <TabBar isReadOnly={isReadOnly} className="flex-1 min-w-0" />

        <div className="flex items-center gap-2 shrink-0">
          {!isReadOnly && (
            <Button
              variant={isEditing ? 'default' : 'outline'}
              size="sm"
              onClick={() => setEditMode(!isEditing)}
              className="gap-1.5"
            >
              {isEditing ? (
                <>
                  <PenLine className="h-3.5 w-3.5" />
                  Done
                </>
              ) : (
                <>
                  <Edit2 className="h-3.5 w-3.5" />
                  Edit
                </>
              )}
            </Button>
          )}

          {isEditing && activeTab && (
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => setAddDialogOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Widget
            </Button>
          )}
        </div>
      </div>

      {/* ── Tab grids: all mounted; inactive ones are visibility:hidden ───────── */}
      <div className="relative">
        {tabs.map((tab) => (
          <TabGrid
            key={`${tab.id}-${tabMountKeys[tab.id] ?? 0}`}
            tab={tab}
            isActive={tab.id === activeTabId}
            isEditing={isEditing}
            isReadOnly={isReadOnly}
            orgId={orgId}
            siteId={effectiveSiteId}
            onOpenSettings={handleOpenSettings}
          />
        ))}
      </div>

      {/* ── Add-widget dialog ─────────────────────────────────────────────────── */}
      <AddWidgetDialog
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        onAdd={handleAddWidget}
      />

      {/* ── Widget config panel (Sheet) ──────────────────────────────────────── */}
      <WidgetConfigPanel
        widget={configWidget}
        orgId={orgId}
        siteGroupId={siteGroupId}
        open={configPanelWidgetId !== null}
        onOpenChange={(open) => {
          if (!open) setConfigPanelWidgetId(null);
        }}
        onChange={handleConfigChange}
      />
    </div>
  );
}

export default DashboardGrid;
