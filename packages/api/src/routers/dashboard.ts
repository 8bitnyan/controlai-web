import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@controlai-web/db';
import { safeParseWidgetConfig } from '@controlai-web/shared-types';
import { router, orgProcedure } from '../trpc';

// ─── Widget type literals (mirrors WidgetType union) ──────────────────────────

const WIDGET_TYPES = [
  'sensor-graph',
  'gauge',
  'numeric-display',
  'data-table',
  'map',
  'alert-indicator',
] as const;

// ─── Layout schema ─────────────────────────────────────────────────────────────

const layoutBreakpointSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  w: z.number().int().positive(),
  h: z.number().int().positive(),
  minW: z.number().int().positive().optional(),
  minH: z.number().int().positive().optional(),
});

const widgetLayoutSchema = z.object({
  lg: layoutBreakpointSchema,
  md: layoutBreakpointSchema.optional(),
});

// ─── Save input schemas ────────────────────────────────────────────────────────

const saveWidgetSchema = z.object({
  id: z.string().cuid().optional(),
  type: z.enum(WIDGET_TYPES),
  title: z.string(),
  config: z.unknown(),
  layout: widgetLayoutSchema,
  order: z.number().int().nonnegative(),
});

const saveTabSchema = z.object({
  id: z.string().cuid().optional(),
  name: z.string().min(1),
  order: z.number().int().nonnegative(),
  widgets: z.array(saveWidgetSchema),
});

// ─── Shared load helper ────────────────────────────────────────────────────────

/** Loads a dashboard with its tabs and widgets. Creates a default 'Overview' tab when none exist. */
async function loadDashboard(prisma: PrismaClient, siteGroupId: string) {
  let dashboard = await prisma.dashboard.findUnique({
    where: { siteId: siteGroupId },
    include: {
      tabs: {
        orderBy: { order: 'asc' },
        include: {
          widgets: { orderBy: { order: 'asc' } },
        },
      },
    },
  });

  if (!dashboard || dashboard.tabs.length === 0) {
    if (!dashboard) {
      dashboard = await prisma.dashboard.create({
        data: { siteId: siteGroupId },
        include: { tabs: { include: { widgets: true } } },
      });
    }
    const defaultTab = await prisma.dashboardTab.create({
      data: { dashboardId: dashboard.id, name: 'Overview', order: 0 },
      include: { widgets: { orderBy: { order: 'asc' } } },
    });
    dashboard = { ...dashboard, tabs: [defaultTab] };
  }

  return {
    id: dashboard.id,
    tabs: dashboard.tabs.map((tab) => ({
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
}

// ─── Router ───────────────────────────────────────────────────────────────────

export const dashboardRouter = router({
  /**
   * Load the dashboard for a SiteGroup.
   * Creates a default 'Overview' tab when no dashboard or no tabs exist.
   */
  load: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), siteGroupId: z.string().cuid() }))
    .query(async ({ ctx, input }) => {
      const sg = await ctx.prisma.site.findFirst({
        where: { id: input.siteGroupId, project: { orgId: ctx.orgId! } },
      });
      if (!sg) throw new TRPCError({ code: 'FORBIDDEN' });

      return loadDashboard(ctx.prisma, input.siteGroupId);
    }),

  /**
   * Transactionally persist the full dashboard tab/widget tree for a SiteGroup.
   * Returns the saved structure (same shape as load).
   */
  save: orgProcedure
    .input(
      z.object({
        orgId: z.string().cuid(),
        siteGroupId: z.string().cuid(),
        tabs: z.array(saveTabSchema),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const sg = await ctx.prisma.site.findFirst({
        where: { id: input.siteGroupId, project: { orgId: ctx.orgId! } },
      });
      if (!sg) throw new TRPCError({ code: 'FORBIDDEN' });

      await ctx.prisma.$transaction(async (tx) => {
        // 1. Upsert dashboard row
        const dashboard = await tx.dashboard.upsert({
          where: { siteId: input.siteGroupId },
          create: { siteId: input.siteGroupId },
          update: {},
          select: { id: true },
        });

        // 2. Delete orphaned tabs (cascades their widgets)
        const incomingTabIds = input.tabs.flatMap((t) => (t.id ? [t.id] : []));
        await tx.dashboardTab.deleteMany({
          where: { dashboardId: dashboard.id, id: { notIn: incomingTabIds } },
        });

        // 3. Upsert/create each tab and its widgets
        for (const tab of input.tabs) {
          let tabId: string;

          if (tab.id) {
            await tx.dashboardTab.upsert({
              where: { id: tab.id },
              create: { id: tab.id, dashboardId: dashboard.id, name: tab.name, order: tab.order },
              update: { name: tab.name, order: tab.order },
            });
            tabId = tab.id;
          } else {
            const created = await tx.dashboardTab.create({
              data: { dashboardId: dashboard.id, name: tab.name, order: tab.order },
              select: { id: true },
            });
            tabId = created.id;
          }

          // Delete orphaned widgets for this tab
          const incomingWidgetIds = tab.widgets.flatMap((w) => (w.id ? [w.id] : []));
          await tx.dashboardWidget.deleteMany({
            where: { tabId, id: { notIn: incomingWidgetIds } },
          });

          // Upsert/create each widget
          for (const widget of tab.widgets) {
            const validatedConfig = safeParseWidgetConfig(widget.config, widget.type);

            const widgetData = {
              tabId,
              type: widget.type,
              title: widget.title,
              config: validatedConfig as unknown as Prisma.InputJsonValue,
              layout: widget.layout as unknown as Prisma.InputJsonValue,
              order: widget.order,
            };

            if (widget.id) {
              await tx.dashboardWidget.upsert({
                where: { id: widget.id },
                create: { id: widget.id, ...widgetData },
                update: {
                  type: widgetData.type,
                  title: widgetData.title,
                  config: widgetData.config,
                  layout: widgetData.layout,
                  order: widgetData.order,
                },
              });
            } else {
              await tx.dashboardWidget.create({ data: widgetData });
            }
          }
        }
      });

      return loadDashboard(ctx.prisma, input.siteGroupId);
    }),
});
