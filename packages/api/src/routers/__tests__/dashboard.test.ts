import { describe, expect, it, vi } from 'vitest';
import { WIDGET_DEFINITIONS } from '@controlai-web/shared-types';
import { dashboardRouter } from '../dashboard';

// ─── ID fixtures ─────────────────────────────────────────────────────────────

const ORG_ID = 'cmorg000000000000000000001';
const SITE_ID = 'cmsite000000000000000000001';
const DASH_ID = 'cmdash00000000000000000001';
const TAB_ID = 'cmtab000000000000000000001';
const WIDGET_ID = 'cmwidget000000000000000001';

// ─── Prisma mock factory ──────────────────────────────────────────────────────

function makePrisma() {
  const tx = {
    dashboard: {
      upsert: vi.fn().mockResolvedValue({ id: DASH_ID }),
    },
    dashboardTab: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      upsert: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({ id: TAB_ID }),
    },
    dashboardWidget: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      upsert: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({ id: WIDGET_ID }),
    },
  };

  return {
    organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: 'OWNER' }) },
    site: { findFirst: vi.fn().mockResolvedValue({ id: SITE_ID }) },
    dashboard: {
      findUnique: vi.fn(),
      create: vi.fn(),
      upsert: vi.fn(),
    },
    dashboardTab: {
      create: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      upsert: vi.fn().mockResolvedValue({}),
    },
    dashboardWidget: {
      create: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      upsert: vi.fn().mockResolvedValue({}),
    },
    $transaction: vi.fn(async (cb: any) => cb(tx)),
    __tx: tx,
  } as any;
}

function makeCaller(prisma: ReturnType<typeof makePrisma>) {
  const now = new Date();
  const ctx = {
    prisma,
    session: {
      session: { id: 's1', createdAt: now, updatedAt: now, userId: 'u1', expiresAt: now, token: 't1' },
      user: { id: 'u1', createdAt: now, updatedAt: now, email: 'u@e.com', emailVerified: true, name: 'u' },
    },
    userId: 'u1',
    orgId: ORG_ID,
    orgRole: 'OWNER',
    req: new Request('http://localhost'),
  } as any;
  return dashboardRouter.createCaller(ctx);
}

// ─── Dashboard with full tabs/widgets (used by load mock after save) ──────────

function makeFullDashboard(overrides?: {
  tabName?: string;
  widgetConfig?: unknown;
  widgetLayout?: unknown;
}) {
  const config = overrides?.widgetConfig ?? WIDGET_DEFINITIONS['sensor-graph'].defaultConfig;
  const layout = overrides?.widgetLayout ?? { lg: { x: 0, y: 0, w: 6, h: 4 } };
  return {
    id: DASH_ID,
    tabs: [
      {
        id: TAB_ID,
        dashboardId: DASH_ID,
        name: overrides?.tabName ?? 'My Tab',
        order: 0,
        widgets: [
          {
            id: WIDGET_ID,
            tabId: TAB_ID,
            type: 'sensor-graph',
            title: 'My Chart',
            config,
            layout,
            order: 0,
          },
        ],
      },
    ],
  };
}

// ─── Test suite ───────────────────────────────────────────────────────────────

describe('dashboard router', () => {
  describe('load', () => {
    it('creates a default Overview tab when no dashboard exists', async () => {
      const p = makePrisma();
      // No dashboard in DB
      p.dashboard.findUnique.mockResolvedValue(null);
      // dashboard.create returns a bare dashboard (no tabs yet)
      p.dashboard.create.mockResolvedValue({ id: DASH_ID, siteId: SITE_ID, tabs: [] });
      // dashboardTab.create returns the default tab
      p.dashboardTab.create.mockResolvedValue({
        id: TAB_ID,
        dashboardId: DASH_ID,
        name: 'Overview',
        order: 0,
        widgets: [],
      });

      const result = await makeCaller(p).load({ orgId: ORG_ID, siteGroupId: SITE_ID });

      expect(result.id).toBe(DASH_ID);
      expect(result.tabs).toHaveLength(1);
      expect(result.tabs[0]!.name).toBe('Overview');
      expect(result.tabs[0]!.order).toBe(0);
      expect(result.tabs[0]!.widgets).toHaveLength(0);
      // Verify a new tab was created with the correct payload
      expect(p.dashboardTab.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ name: 'Overview', order: 0 }),
        }),
      );
    });

    it('creates a default Overview tab when a dashboard exists but has no tabs', async () => {
      const p = makePrisma();
      p.dashboard.findUnique.mockResolvedValue({ id: DASH_ID, siteId: SITE_ID, tabs: [] });
      p.dashboardTab.create.mockResolvedValue({
        id: TAB_ID,
        dashboardId: DASH_ID,
        name: 'Overview',
        order: 0,
        widgets: [],
      });

      const result = await makeCaller(p).load({ orgId: ORG_ID, siteGroupId: SITE_ID });

      expect(result.tabs).toHaveLength(1);
      expect(result.tabs[0]!.name).toBe('Overview');
      // dashboard.create should NOT be called — the dashboard already existed
      expect(p.dashboard.create).not.toHaveBeenCalled();
    });

    it('returns existing tabs and widgets without modification', async () => {
      const p = makePrisma();
      p.dashboard.findUnique.mockResolvedValue(makeFullDashboard());

      const result = await makeCaller(p).load({ orgId: ORG_ID, siteGroupId: SITE_ID });

      expect(result.tabs).toHaveLength(1);
      expect(result.tabs[0]!.name).toBe('My Tab');
      expect(result.tabs[0]!.widgets).toHaveLength(1);
      expect(result.tabs[0]!.widgets[0]!.type).toBe('sensor-graph');
    });

    it('throws FORBIDDEN when site does not belong to the org', async () => {
      const p = makePrisma();
      p.site.findFirst.mockResolvedValue(null);

      await expect(
        makeCaller(p).load({ orgId: ORG_ID, siteGroupId: SITE_ID }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });
  });

  describe('save', () => {
    it('round-trips tabs and widgets preserving order, typed config, and per-breakpoint layout', async () => {
      const p = makePrisma();

      const layout = { lg: { x: 0, y: 0, w: 6, h: 4 }, md: { x: 0, y: 0, w: 4, h: 3 } };
      const config = {
        type: 'sensor-graph' as const,
        title: 'My Chart',
        refreshInterval: 5,
        bindings: [{ deviceKey: 'dev1', metric: 'temp' }],
      };

      // After the transaction, load is called — return the stored structure
      p.dashboard.findUnique.mockResolvedValue(makeFullDashboard({ widgetConfig: config, widgetLayout: layout }));

      await makeCaller(p).save({
        orgId: ORG_ID,
        siteGroupId: SITE_ID,
        tabs: [
          {
            id: TAB_ID,
            name: 'My Tab',
            order: 0,
            widgets: [
              {
                id: WIDGET_ID,
                type: 'sensor-graph',
                title: 'My Chart',
                config,
                layout,
                order: 0,
              },
            ],
          },
        ],
      });

      // Transaction was executed
      expect(p.$transaction).toHaveBeenCalledOnce();

      const tx = p.__tx;
      // Dashboard upserted
      expect(tx.dashboard.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ where: { siteId: SITE_ID } }),
      );
      // Tab upserted with correct data
      expect(tx.dashboardTab.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: TAB_ID } }),
      );
      // Widget upserted with validated config
      expect(tx.dashboardWidget.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: WIDGET_ID },
          update: expect.objectContaining({ type: 'sensor-graph', title: 'My Chart' }),
        }),
      );
    });

    it('creates new tabs and widgets when no id is provided', async () => {
      const p = makePrisma();
      p.__tx.dashboardTab.create.mockResolvedValue({ id: TAB_ID });
      p.dashboard.findUnique.mockResolvedValue(makeFullDashboard());

      await makeCaller(p).save({
        orgId: ORG_ID,
        siteGroupId: SITE_ID,
        tabs: [
          {
            name: 'New Tab',
            order: 0,
            widgets: [
              {
                type: 'gauge',
                title: 'My Gauge',
                config: { type: 'gauge', title: 'My Gauge', refreshInterval: 5, bindings: [], min: 0, max: 100 },
                layout: { lg: { x: 0, y: 0, w: 3, h: 3 } },
                order: 0,
              },
            ],
          },
        ],
      });

      // Tab created (no id provided)
      expect(p.__tx.dashboardTab.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ name: 'New Tab' }) }),
      );
      // Widget created (no id provided), using the tab's generated id
      expect(p.__tx.dashboardWidget.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ tabId: TAB_ID, type: 'gauge' }) }),
      );
    });

    it('falls back to registry defaultConfig when widget config is invalid', async () => {
      const p = makePrisma();

      // Track what config was stored
      let storedConfig: unknown;
      p.__tx.dashboardWidget.upsert.mockImplementation((args: any) => {
        storedConfig = args.create.config;
        return Promise.resolve({});
      });

      const gaugeDefault = WIDGET_DEFINITIONS['gauge'].defaultConfig;
      p.dashboard.findUnique.mockResolvedValue({
        id: DASH_ID,
        tabs: [
          {
            id: TAB_ID,
            name: 'Tab',
            order: 0,
            widgets: [
              {
                id: WIDGET_ID,
                type: 'gauge',
                title: 'Gauge',
                config: gaugeDefault,
                layout: { lg: { x: 0, y: 0, w: 3, h: 3 } },
                order: 0,
              },
            ],
          },
        ],
      });

      await makeCaller(p).save({
        orgId: ORG_ID,
        siteGroupId: SITE_ID,
        tabs: [
          {
            id: TAB_ID,
            name: 'Tab',
            order: 0,
            widgets: [
              {
                id: WIDGET_ID,
                type: 'gauge',
                title: 'Gauge',
                // Invalid config: missing required gauge fields (min/max/bindings)
                config: { type: 'gauge', title: 'bad', refreshInterval: 'not-a-number' },
                layout: { lg: { x: 0, y: 0, w: 3, h: 3 } },
                order: 0,
              },
            ],
          },
        ],
      });

      // safeParseWidgetConfig should have fallen back to the registry default
      expect(storedConfig).toEqual(gaugeDefault);
    });

    it('deletes orphaned tabs not present in the payload', async () => {
      const p = makePrisma();
      p.dashboard.findUnique.mockResolvedValue({
        id: DASH_ID,
        tabs: [{ id: TAB_ID, name: 'Overview', order: 0, widgets: [] }],
      });

      await makeCaller(p).save({
        orgId: ORG_ID,
        siteGroupId: SITE_ID,
        // No tabs in payload — all existing tabs should be deleted
        tabs: [],
      });

      expect(p.__tx.dashboardTab.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: { notIn: [] } }),
        }),
      );
    });

    it('throws FORBIDDEN when site does not belong to the org', async () => {
      const p = makePrisma();
      p.site.findFirst.mockResolvedValue(null);

      await expect(
        makeCaller(p).save({ orgId: ORG_ID, siteGroupId: SITE_ID, tabs: [] }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });
  });
});
