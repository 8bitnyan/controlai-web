'use client';

import { create } from 'zustand';
import type { WidgetType, WidgetConfig } from '@controlai-web/shared-types';

// ─── Domain types ──────────────────────────────────────────────────────────────

/** react-grid-layout per-breakpoint layout entry for a single widget. */
export interface WidgetLayout {
  x: number;
  y: number;
  w: number;
  h: number;
  minW?: number;
  minH?: number;
}

export interface WidgetLayouts {
  lg: WidgetLayout;
  md?: WidgetLayout;
}

export interface DashboardWidget {
  id: string;
  type: WidgetType;
  title: string;
  config: WidgetConfig;
  layout: WidgetLayouts;
  order: number;
}

export interface DashboardTab {
  id: string;
  name: string;
  order: number;
  widgets: DashboardWidget[];
}

// ─── Payload shapes (mirror the tRPC router load/save contract) ─────────────

export interface LoadPayload {
  id: string;
  tabs: Array<{
    id: string;
    name: string;
    order: number;
    widgets: Array<{
      id: string;
      type: string;
      title: string;
      config: unknown;
      layout: unknown;
      order: number;
    }>;
  }>;
}

export interface SavePayload {
  orgId: string;
  siteGroupId: string;
  tabs: Array<{
    id?: string;
    name: string;
    order: number;
    widgets: Array<{
      id?: string;
      type: string;
      title: string;
      config: WidgetConfig;
      layout: WidgetLayouts;
      order: number;
    }>;
  }>;
}

/** Called by the grid component after a successful tRPC mutation. */
export type SaveExecutor = (payload: SavePayload) => Promise<void>;

// ─── Store state + actions ────────────────────────────────────────────────────

interface DashboardState {
  tabs: DashboardTab[];
  activeTabId: string | null;
  editMode: boolean;
  dirty: boolean;

  /** Injected by the grid component — keeps the store framework-pure. */
  _saveExecutor: SaveExecutor | null;
  /** Identity context needed for save payload; set alongside _saveExecutor. */
  _saveContext: { orgId: string; siteGroupId: string } | null;

  // ── Actions ────────────────────────────────────────────────────────────────

  /** Wire the save executor from a React component (e.g. dashboard-grid). */
  init: (executor: SaveExecutor, context: { orgId: string; siteGroupId: string }) => void;

  /** Populate state from a router load response. Clears dirty. */
  load: (payload: LoadPayload) => void;

  /** Persist tabs/widgets via the injected executor. Clears dirty on success. */
  save: () => Promise<void>;

  setActiveTab: (tabId: string) => void;
  addTab: (name?: string) => void;
  renameTab: (tabId: string, name: string) => void;
  /** No-op when only one tab remains. */
  deleteTab: (tabId: string) => void;
  reorderTabs: (orderedIds: string[]) => void;

  addWidget: (tabId: string, widget: Omit<DashboardWidget, 'order'>) => void;
  removeWidget: (tabId: string, widgetId: string) => void;
  updateWidgetConfig: (tabId: string, widgetId: string, config: WidgetConfig) => void;
  updateWidgetLayout: (tabId: string, widgetId: string, layout: WidgetLayouts) => void;

  setEditMode: (enabled: boolean) => void;
}

// ─── Debounce ref (lives outside Zustand state — no immer/immutability needed) ─

let _debounceTimer: ReturnType<typeof setTimeout> | null = null;
const DEBOUNCE_MS = 800;

function scheduleDebounce(fn: () => void): void {
  if (_debounceTimer !== null) {
    clearTimeout(_debounceTimer);
  }
  _debounceTimer = setTimeout(() => {
    _debounceTimer = null;
    fn();
  }, DEBOUNCE_MS);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sortByOrder<T extends { order: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.order - b.order);
}

function reindexOrder<T extends { order: number }>(items: T[]): T[] {
  return items.map((item, i) => ({ ...item, order: i }));
}

function mapTabs(
  tabs: DashboardTab[],
  tabId: string,
  fn: (tab: DashboardTab) => DashboardTab,
): DashboardTab[] {
  return tabs.map((t) => (t.id === tabId ? fn(t) : t));
}

function mapWidgets(
  widgets: DashboardWidget[],
  widgetId: string,
  fn: (w: DashboardWidget) => DashboardWidget,
): DashboardWidget[] {
  return widgets.map((w) => (w.id === widgetId ? fn(w) : w));
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const useDashboardStore = create<DashboardState>((set, get) => ({
  tabs: [],
  activeTabId: null,
  editMode: false,
  dirty: false,
  _saveExecutor: null,
  _saveContext: null,

  init(executor, context) {
    set({ _saveExecutor: executor, _saveContext: context });
  },

  load(payload) {
    const tabs: DashboardTab[] = sortByOrder(
      payload.tabs.map((rawTab) => ({
        id: rawTab.id,
        name: rawTab.name,
        order: rawTab.order,
        widgets: sortByOrder(
          rawTab.widgets.map((rawWidget) => {
            const safeLayout =
              rawWidget.layout !== null &&
              typeof rawWidget.layout === 'object' &&
              'lg' in (rawWidget.layout as object)
                ? (rawWidget.layout as WidgetLayouts)
                : ({ lg: { x: 0, y: 0, w: 4, h: 3 } } satisfies WidgetLayouts);

            return {
              id: rawWidget.id,
              type: rawWidget.type as WidgetType,
              title: rawWidget.title,
              config: rawWidget.config as WidgetConfig,
              layout: safeLayout,
              order: rawWidget.order,
            };
          }),
        ),
      })),
    );

    const firstTabId = tabs[0]?.id ?? null;
    set({ tabs, activeTabId: firstTabId, dirty: false });
  },

  async save() {
    const { _saveExecutor, _saveContext, tabs } = get();
    if (!_saveExecutor || !_saveContext) return;

    const payload: SavePayload = {
      orgId: _saveContext.orgId,
      siteGroupId: _saveContext.siteGroupId,
      tabs: tabs.map((tab) => ({
        id: tab.id,
        name: tab.name,
        order: tab.order,
        widgets: tab.widgets.map((w) => ({
          id: w.id,
          type: w.type,
          title: w.title,
          config: w.config,
          layout: w.layout,
          order: w.order,
        })),
      })),
    };

    await _saveExecutor(payload);
    set({ dirty: false });
  },

  setActiveTab(tabId) {
    set({ activeTabId: tabId });
  },

  addTab(name) {
    const { tabs } = get();
    const newTab: DashboardTab = {
      id: crypto.randomUUID(),
      name: name ?? `Tab ${tabs.length + 1}`,
      order: tabs.length,
      widgets: [],
    };
    set({ tabs: [...tabs, newTab], dirty: true, activeTabId: newTab.id });
  },

  renameTab(tabId, name) {
    const { tabs } = get();
    set({ tabs: mapTabs(tabs, tabId, (t) => ({ ...t, name })), dirty: true });
  },

  deleteTab(tabId) {
    const { tabs, activeTabId } = get();
    if (tabs.length <= 1) return; // guard: never delete the last tab
    const remaining = reindexOrder(tabs.filter((t) => t.id !== tabId));
    const newActiveId =
      activeTabId === tabId ? (remaining[0]?.id ?? null) : activeTabId;
    set({ tabs: remaining, activeTabId: newActiveId, dirty: true });
  },

  reorderTabs(orderedIds) {
    const { tabs } = get();
    const byId = new Map(tabs.map((t) => [t.id, t]));
    const reordered: DashboardTab[] = orderedIds
      .filter((id) => byId.has(id))
      .map((id, i) => ({ ...byId.get(id)!, order: i }));
    set({ tabs: reordered, dirty: true });
  },

  addWidget(tabId, widget) {
    const { tabs } = get();
    const newTabs = mapTabs(tabs, tabId, (tab) => {
      const newWidget: DashboardWidget = { ...widget, order: tab.widgets.length };
      return { ...tab, widgets: [...tab.widgets, newWidget] };
    });
    set({ tabs: newTabs, dirty: true });
  },

  removeWidget(tabId, widgetId) {
    const { tabs } = get();
    const newTabs = mapTabs(tabs, tabId, (tab) => ({
      ...tab,
      widgets: reindexOrder(tab.widgets.filter((w) => w.id !== widgetId)),
    }));
    set({ tabs: newTabs, dirty: true });
  },

  updateWidgetConfig(tabId, widgetId, config) {
    const { tabs } = get();
    const newTabs = mapTabs(tabs, tabId, (tab) => ({
      ...tab,
      widgets: mapWidgets(tab.widgets, widgetId, (w) => ({ ...w, config })),
    }));
    set({ tabs: newTabs, dirty: true });
    scheduleDebounce(() => get().save());
  },

  updateWidgetLayout(tabId, widgetId, layout) {
    const { tabs } = get();
    const newTabs = mapTabs(tabs, tabId, (tab) => ({
      ...tab,
      widgets: mapWidgets(tab.widgets, widgetId, (w) => ({ ...w, layout })),
    }));
    set({ tabs: newTabs, dirty: true });
    scheduleDebounce(() => get().save());
  },

  setEditMode(enabled) {
    set({ editMode: enabled });
  },
}));
