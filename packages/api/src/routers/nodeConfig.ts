import { TRPCError } from '@trpc/server';
import { assertKnownDeviceType } from '@controlai-web/shared-types';
import { z } from 'zod';
import { deleteDeviceInternal, ensureDeviceRowForNode } from '../lib/device-internal';
import { resolveRs485Owner } from '../lib/rs485-ownership';
import type { OwnerResolvable, OwnerResolvableEdge } from '../lib/rs485-ownership';
import { router, orgProcedure } from '../trpc';

export const nodeConfigRouter = router({
  /**
   * Load the latest NodeConfig for a SiteGroup (highest version), regardless
   * of isActive. isActive is applied-metadata only and is not the editor
   * selector — the editor always shows the most recent saved state.
   * Returns null when no config exists for the SiteGroup.
   */
  load: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), siteGroupId: z.string().cuid() }))
    .query(async ({ ctx, input }) => {
      // Verify the siteGroup belongs to the org
      const sg = await ctx.prisma.site.findFirst({
        where: { id: input.siteGroupId, project: { orgId: ctx.orgId! } },
      });
      if (!sg) throw new TRPCError({ code: 'FORBIDDEN' });

      const target = await ctx.prisma.nodeConfig.findFirst({
        where: { siteId: input.siteGroupId },
        orderBy: { version: 'desc' },
      });
      if (!target) return null;

      const nodes = ((target.nodes as unknown[]) ?? []) as Array<{ id?: string; data?: { deviceTypeId?: string; deviceTypeVersion?: string } } & Record<string, unknown>>;
      const missingVersionTypeIds = Array.from(
        new Set(
          nodes
            .filter((node) => node.data?.deviceTypeId && !node.data?.deviceTypeVersion)
            .map((node) => node.data?.deviceTypeId)
            .filter((id): id is string => Boolean(id)),
        ),
      );

      if (missingVersionTypeIds.length === 0) {
        return { ...target, isDirty: false, warnings: [] };
      }

      const rows = await ctx.prisma.deviceType.findMany({
        where: { id: { in: missingVersionTypeIds } },
        select: { id: true, currentVersion: true },
      });
      const versionByTypeId = new Map(rows.map((row) => [row.id, row.currentVersion]));
      const warnings: Array<{ code: 'NODE_PINNED_TO_UNKNOWN_VERSION'; nodeId?: string; deviceTypeId: string }> = [];
      let touched = false;
      const backfilledNodes = nodes.map((node) => {
        const deviceTypeId = node.data?.deviceTypeId;
        if (!deviceTypeId || node.data?.deviceTypeVersion) return node;
        const currentVersion = versionByTypeId.get(deviceTypeId);
        if (!currentVersion) {
          warnings.push({ code: 'NODE_PINNED_TO_UNKNOWN_VERSION', nodeId: node.id, deviceTypeId });
          return node;
        }
        touched = true;
        return {
          ...node,
          data: {
            ...(node.data ?? {}),
            deviceTypeVersion: currentVersion,
          },
        };
      });

      return {
        ...target,
        nodes: backfilledNodes,
        isDirty: touched,
        warnings,
      };
    }),

  /**
   * Save a draft NodeConfig (isActive=false).
   * If a draft already exists (no appliedAt), it updates in-place.
   * If the latest version is active (was applied), it creates a new version.
   */
  save: orgProcedure
    .input(
      z.object({
        orgId: z.string().cuid(),
        siteGroupId: z.string().cuid(),
        nodes: z.array(z.unknown()),
        edges: z.array(z.unknown()),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const sg = await ctx.prisma.site.findFirst({
        where: { id: input.siteGroupId, project: { orgId: ctx.orgId! } },
      });
      if (!sg) throw new TRPCError({ code: 'FORBIDDEN' });

      for (const node of input.nodes) {
        const parsedNode = z
          .object({
            data: z
              .object({
                deviceTypeId: z.string().optional(),
                deviceTypeVersion: z.string().optional(),
              })
              .optional(),
          })
          .passthrough()
          .parse(node);
        const deviceTypeId = parsedNode.data?.deviceTypeId;
        if (!deviceTypeId) continue;
        try {
          assertKnownDeviceType(deviceTypeId);
        } catch {
          const pinnedVersion = parsedNode.data?.deviceTypeVersion;
          if (!pinnedVersion) {
            throw new TRPCError({ code: 'BAD_REQUEST', message: `Unknown device-type: ${deviceTypeId}` });
          }
          const deletedType = await ctx.prisma.deviceType.findFirst({
            where: { id: deviceTypeId, deletedAt: { not: null } },
            select: { id: true },
          });
          if (!deletedType) {
            throw new TRPCError({ code: 'BAD_REQUEST', message: `Unknown device-type: ${deviceTypeId}` });
          }
          const versionRow = await ctx.prisma.deviceTypeVersion.findUnique({
            where: {
              deviceTypeId_version: {
                deviceTypeId,
                version: pinnedVersion,
              },
            },
            select: { version: true },
          });
          if (!versionRow) {
            throw new TRPCError({ code: 'BAD_REQUEST', message: `Unknown device-type: ${deviceTypeId}@${pinnedVersion}` });
          }
        }
      }

      // Find the latest version
      const latest = await ctx.prisma.nodeConfig.findFirst({
        where: { siteId: input.siteGroupId },
        orderBy: { version: 'desc' },
      });

      type ConfigNode = { id: string; data?: { deviceTypeId?: string; config?: unknown } };
      type ConfigEdge = { source?: string; target?: string };

      const previousNodes = latest ? ((latest.nodes as unknown as ConfigNode[]) ?? []) : [];
      const newNodes = input.nodes as ConfigNode[];
      const newEdges = input.edges as ConfigEdge[];

      const persisted = await (!latest || latest.isActive
        ? ctx.prisma.nodeConfig.create({
            data: {
              siteId: input.siteGroupId,
              version: latest ? latest.version + 1 : 1,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              nodes: input.nodes as any,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              edges: input.edges as any,
              isActive: false,
            },
          })
        : ctx.prisma.nodeConfig.update({
            where: { id: latest.id },
            data: {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              nodes: input.nodes as any,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              edges: input.edges as any,
              updatedAt: new Date(),
            },
          }));

      const prevIds = new Set(previousNodes.map((n) => n.id));
      const newIds = new Set(newNodes.map((n) => n.id));
      const added = newNodes.filter((n) => !prevIds.has(n.id));
      const removed = previousNodes.filter((n) => !newIds.has(n.id));

      // Fetch all current device rows for nodes present in the new config.
      // Used for both adding new nodes (parent lookup) and reconciling ownership
      // of existing nodes without N+1 queries.
      const currentDevices = await ctx.prisma.device.findMany({
        where: { siteId: input.siteGroupId, canvasNodeId: { in: newNodes.map((n) => n.id) } },
        select: { deviceKey: true, canvasNodeId: true, parentDeviceKey: true },
      });
      const deviceByCanvasNodeId = new Map(currentDevices.map((d) => [d.canvasNodeId, d]));

      const resolvedOwnerDeviceKey = (nodeId: string): string | null => {
        const ownerCanvasNodeId = resolveRs485Owner(
          newNodes.find((n) => n.id === nodeId) as OwnerResolvable,
          newNodes as OwnerResolvable[],
          newEdges as OwnerResolvableEdge[],
        );
        if (!ownerCanvasNodeId) return null;
        return deviceByCanvasNodeId.get(ownerCanvasNodeId)?.deviceKey ?? null;
      };

      // Create device rows for newly-added nodes (idempotent via ensureDeviceRowForNode).
      for (const node of added) {
        const parentDeviceKey = resolvedOwnerDeviceKey(node.id);
        await ensureDeviceRowForNode({
          siteId: input.siteGroupId,
          canvasNodeId: node.id,
          deviceTypeId: node.data?.deviceTypeId ?? 'core-generic-sensor',
          parentDeviceKey,
          config: (node.data?.config ?? {}) as object,
          simulationDesired: true,
          orgId: ctx.orgId!,
          userId: ctx.userId,
          db: ctx.prisma,
        });
      }

      for (const node of removed) {
        const device = await ctx.prisma.device.findUnique({
          where: {
            siteId_canvasNodeId: {
              siteId: input.siteGroupId,
              canvasNodeId: node.id,
            },
          },
          select: { deviceKey: true },
        });
        if (!device) continue;
        await deleteDeviceInternal({
          deviceKey: device.deviceKey,
          db: ctx.prisma,
          orgId: ctx.orgId!,
          userId: ctx.userId,
        });
      }

      // Self-heal: for nodes present in the new config but whose Device row went
      // missing (not in the ADDED diff — they were present before), create the row.
      // Parent is resolved after the fresh-map rebuild below.
      const addedIds = new Set(added.map((n) => n.id));
      for (const node of newNodes) {
        if (addedIds.has(node.id)) continue;
        if (deviceByCanvasNodeId.has(node.id)) continue; // exists — no heal needed
        await ensureDeviceRowForNode({
          siteId: input.siteGroupId,
          canvasNodeId: node.id,
          deviceTypeId: node.data?.deviceTypeId ?? 'core-generic-sensor',
          parentDeviceKey: null,
          config: (node.data?.config ?? {}) as object,
          simulationDesired: true,
          orgId: ctx.orgId!,
          userId: ctx.userId,
          db: ctx.prisma,
        });
      }

      // Rebuild device map after all creates/heals so parent resolution sees
      // every node that now has a Device row (including those just created).
      const freshDevices = await ctx.prisma.device.findMany({
        where: { siteId: input.siteGroupId, canvasNodeId: { in: newNodes.map((n) => n.id) } },
        select: { deviceKey: true, canvasNodeId: true, parentDeviceKey: true },
      });
      const freshDeviceMap = new Map(freshDevices.map((d) => [d.canvasNodeId, d]));

      const resolvedOwnerDeviceKeyFresh = (nodeId: string): string | null => {
        const ownerCanvasNodeId = resolveRs485Owner(
          newNodes.find((n) => n.id === nodeId) as OwnerResolvable,
          newNodes as OwnerResolvable[],
          newEdges as OwnerResolvableEdge[],
        );
        if (!ownerCanvasNodeId) return null;
        return freshDeviceMap.get(ownerCanvasNodeId)?.deviceKey ?? null;
      };

      // Reconcile RS-485 ownership for ALL nodes in the config (includes newly
      // added and healed rows). Only writes when parent actually changed.
      for (const node of newNodes) {
        const existing = freshDeviceMap.get(node.id);
        if (!existing) continue;

        const desiredParentDeviceKey = resolvedOwnerDeviceKeyFresh(node.id);
        const currentParentDeviceKey = existing.parentDeviceKey ?? null;

        if (desiredParentDeviceKey !== currentParentDeviceKey) {
          await ctx.prisma.device.update({
            where: { deviceKey: existing.deviceKey },
            data: { parentDeviceKey: desiredParentDeviceKey },
          });
        }
      }

      return persisted;
    }),

  /**
   * List version metadata for a SiteGroup (without nodes/edges payload).
   */
  listVersions: orgProcedure
    .input(z.object({ orgId: z.string().cuid(), siteGroupId: z.string().cuid() }))
    .query(async ({ ctx, input }) => {
      const sg = await ctx.prisma.site.findFirst({
        where: { id: input.siteGroupId, project: { orgId: ctx.orgId! } },
      });
      if (!sg) throw new TRPCError({ code: 'FORBIDDEN' });

      return ctx.prisma.nodeConfig.findMany({
        where: { siteId: input.siteGroupId },
        select: {
          id: true,
          version: true,
          isActive: true,
          appliedAt: true,
          appliedHash: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { version: 'desc' },
      });
    }),

  /**
   * Mark one NodeConfig version as active (clears isActive on all others).
   * Called by apply.commit on success.
   */
  setActive: orgProcedure
    .input(
      z.object({
        orgId: z.string().cuid(),
        nodeConfigId: z.string().cuid(),
        appliedHash: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const nc = await ctx.prisma.nodeConfig.findUnique({
        where: { id: input.nodeConfigId },
        include: { site: { include: { project: true } } },
      });
      if (!nc || nc.site.project.orgId !== ctx.orgId!) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      // Clear all other active flags for this siteGroup
      await ctx.prisma.nodeConfig.updateMany({
        where: { siteId: nc.siteId, isActive: true },
        data: { isActive: false },
      });

      return ctx.prisma.nodeConfig.update({
        where: { id: input.nodeConfigId },
        data: {
          isActive: true,
          appliedAt: new Date(),
          appliedHash: input.appliedHash ?? null,
        },
      });
    }),
});
