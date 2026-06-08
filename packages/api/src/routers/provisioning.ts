/**
 * tRPC `provisioning` router.
 *
 * Exposes the broker provisioning kernel + mqtt/emqx module via tRPC.
 * The underlying service functions (`provisionBroker`, `startBroker`, …) are
 * transport-agnostic so a future node layer can call them directly without tRPC.
 */

import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { router, orgProcedure, ownerAdminProcedure } from '../trpc';
import { writeAudit } from '../lib/audit-writer';

// Kernel
import {
  get as getModule,
  list as listModules,
} from '@controlai-web/provisioning-kernel';
import type { ProjectContext, ProvisionRef } from '@controlai-web/provisioning-kernel';

// Broker-provisioning side-effect import — registers all modules
import '@controlai-web/broker-provisioning';

// ---------------------------------------------------------------------------
// Transport-agnostic service layer
// ---------------------------------------------------------------------------

export interface BrokerProvisionInput {
  orgId: string;
  projectId: string;
  moduleId: string;
  env: 'prod' | 'staging' | 'dev';
  subdomain: string;
  config: unknown;
}

/** Build a `ProjectContext` from a tRPC/service call. */
function buildProjectContext(input: BrokerProvisionInput): ProjectContext {
  return {
    orgId: input.orgId,
    projectId: input.projectId,
    env: input.env,
    subdomain: input.subdomain,
    secrets: {
      get: async (_secretId: string) => {
        throw new Error('SecretResolver.get not wired in tRPC context — use the provisioning library directly');
      },
      put: async (_secretId: string, _value: string, _kmsKeyId?: string) => {
        throw new Error('SecretResolver.put not wired in tRPC context — use the provisioning library directly');
      },
      delete: async (_secretId: string) => {
        throw new Error('SecretResolver.delete not wired in tRPC context — use the provisioning library directly');
      },
    },
  };
}

/**
 * Resolve a module by id, throwing a tRPC NOT_FOUND if unregistered.
 */
function resolveModule(moduleId: string) {
  try {
    return getModule(moduleId);
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    if (code === 'UNKNOWN_MODULE_ID') {
      throw new TRPCError({ code: 'NOT_FOUND', message: `Unknown provisioning module: ${moduleId}` });
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Shared input schemas
// ---------------------------------------------------------------------------

const OrgProjectInput = z.object({
  orgId: z.string().min(1),
  projectId: z.string().min(1),
});

const BrokerRefInput = OrgProjectInput.extend({
  provisionedBrokerId: z.string().min(1),
});

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export const provisioningRouter = router({
  // -------------------------------------------------------------------------
  // Site helpers — used by canvas callers that have siteGroupId but need projectId
  // -------------------------------------------------------------------------
  /**
   * Resolve the `projectId` that owns a given `siteGroupId` (Site row).
   * The canvas context carries `siteGroupId`; `projectId` is required by all
   * provisioning procedures. This endpoint bridges the gap for canvas callers.
   */
  resolveProjectIdFromSite: orgProcedure
    .input(z.object({ orgId: z.string().min(1), siteGroupId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const site = await ctx.prisma.site.findUnique({
        where: { id: input.siteGroupId },
        select: { projectId: true, project: { select: { orgId: true } } },
      });
      if (!site || site.project.orgId !== input.orgId) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'Site not found or access denied',
        });
      }
      return { projectId: site.projectId };
    }),

  // -------------------------------------------------------------------------
  // Module catalog
  // -------------------------------------------------------------------------
  modules: router({
    list: orgProcedure
      .input(OrgProjectInput.pick({ orgId: true }))
      .query(({ input }) => {
        void input; // orgId validated by orgProcedure middleware
        return listModules().map((m) => ({
          id: m.id,
          category: m.category,
          implementation: m.implementation,
          displayName: m.displayName,
          configSchema: m.configSchema,
        }));
      }),
  }),

  // -------------------------------------------------------------------------
  // Broker lifecycle
  // -------------------------------------------------------------------------
  broker: router({
    /**
     * Get a single provisioned broker by ID.
     * Returns the full ProvisionedBroker record for detailed inspection after provision.
     */
    get: orgProcedure
      .input(BrokerRefInput)
      .query(async ({ ctx, input }) => {
        return findBrokerRecord(ctx, input.orgId, input.provisionedBrokerId);
      }),

    /**
     * List provisioned brokers for an org (optionally filtered by projectId and/or canvasNodeId).
     */
    list: orgProcedure
      .input(
        OrgProjectInput.extend({
          projectId: z.string().optional(),
          canvasNodeId: z.string().optional(),
        }),
      )
      .query(async ({ ctx, input }) => {
        const where: Record<string, unknown> = { orgId: input.orgId };
        if (input.projectId) where['projectId'] = input.projectId;
        if (input.canvasNodeId) where['canvasNodeId'] = input.canvasNodeId;

        return ctx.prisma.provisionedBroker.findMany({
          where,
          orderBy: { createdAt: 'desc' },
        });
      }),

    /**
     * Provision a new broker.
     *
     * Returns `{ handles: ProvisionResult, provisionedBroker: ProvisionedBroker | null }`.
     *
     * - `handles` — raw cloud resource handles returned by the module (ECS service name, task ARN,
     *   endpoint host, ports, NLB target group ARN, secret ARN). Includes `handles.recordId` which
     *   is the same as `provisionedBroker.id`.
     * - `provisionedBroker` — the full persisted `ProvisionedBroker` row. Callers MUST capture
     *   `provisionedBroker.id` and use it as `provisionedBrokerId` in all subsequent lifecycle
     *   calls (start/stop/status/healthCheck/update/deprovision).
     *
     * Example:
     * ```ts
     * const { provisionedBroker } = await trpc.provisioning.broker.provision({ ... });
     * const id = provisionedBroker!.id;
     * await trpc.provisioning.broker.start({ provisionedBrokerId: id, ... });
     * ```
     */
    provision: ownerAdminProcedure
      .input(
        OrgProjectInput.extend({
          moduleId: z.string().min(1),
          env: z.enum(['prod', 'staging', 'dev']).default('prod'),
          subdomain: z.string().min(1),
          config: z.record(z.unknown()).default({}),
          /** Optional canvas node to link this provisioned broker to (enables canvas node resolution). */
          canvasNodeId: z.string().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const mod = resolveModule(input.moduleId);

        // Validate module config schema before handing off
        const parsedConfig = mod.configSchema.safeParse(input.config);
        if (!parsedConfig.success) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: `Invalid config for module ${input.moduleId}: ${parsedConfig.error.message}`,
          });
        }

        const projectCtx = buildProjectContext({
          orgId: input.orgId,
          projectId: input.projectId,
          moduleId: input.moduleId,
          env: input.env,
          subdomain: input.subdomain,
          config: parsedConfig.data,
        });

        const result = await mod.provision(projectCtx, parsedConfig.data);

        void writeAudit(ctx.prisma, {
          orgId: input.orgId,
          userId: ctx.userId,
          action: 'provisioning.broker.provision',
          metadata: {
            moduleId: input.moduleId,
            projectId: input.projectId,
            env: input.env,
            canvasNodeId: input.canvasNodeId ?? null,
          },
        });

        // Spec: "a ProvisionedBroker record is returned or referenced".
        // If the module returned a recordId, fetch the persisted record and include it in the
        // response so the caller can immediately use the provisionedBrokerId in lifecycle calls.
        if (result.recordId) {
          // Persist canvasNodeId linkage if provided (the module creates the row without it).
          if (input.canvasNodeId) {
            await ctx.prisma.provisionedBroker.update({
              where: { id: result.recordId },
              data: { canvasNodeId: input.canvasNodeId },
            });
          }

          const brokerRecord = await ctx.prisma.provisionedBroker.findUnique({
            where: { id: result.recordId },
          });
          return {
            handles: result,
            provisionedBroker: brokerRecord,
          };
        }

        // Fallback for modules that do not persist a record (e.g. future in-memory modules)
        return { handles: result, provisionedBroker: null };
      }),

    /**
     * Start a stopped broker (scale ECS service to 1).
     */
    start: ownerAdminProcedure
      .input(BrokerRefInput)
      .mutation(async ({ ctx, input }) => {
        const record = await findBrokerRecord(ctx, input.orgId, input.provisionedBrokerId);
        const mod = resolveModule(record.moduleId);
        const projectCtx = buildProjectContext({
          orgId: input.orgId,
          projectId: input.projectId,
          moduleId: record.moduleId,
          env: record.env as 'prod' | 'staging' | 'dev',
          subdomain: record.endpointHost ?? input.projectId,
          config: record.config,
        });
        const ref: ProvisionRef = { id: record.id };
        await mod.start(projectCtx, ref);

        void writeAudit(ctx.prisma, {
          orgId: input.orgId,
          userId: ctx.userId,
          action: 'provisioning.broker.start',
          targetId: record.id,
          targetType: 'ProvisionedBroker',
        });

        return { success: true };
      }),

    /**
     * Stop a running broker (scale ECS service to 0, preserve state).
     */
    stop: ownerAdminProcedure
      .input(BrokerRefInput)
      .mutation(async ({ ctx, input }) => {
        const record = await findBrokerRecord(ctx, input.orgId, input.provisionedBrokerId);
        const mod = resolveModule(record.moduleId);
        const projectCtx = buildProjectContext({
          orgId: input.orgId,
          projectId: input.projectId,
          moduleId: record.moduleId,
          env: record.env as 'prod' | 'staging' | 'dev',
          subdomain: record.endpointHost ?? input.projectId,
          config: record.config,
        });
        const ref: ProvisionRef = { id: record.id };
        await mod.stop(projectCtx, ref);

        void writeAudit(ctx.prisma, {
          orgId: input.orgId,
          userId: ctx.userId,
          action: 'provisioning.broker.stop',
          targetId: record.id,
          targetType: 'ProvisionedBroker',
        });

        return { success: true };
      }),

    /**
     * Get the current lifecycle status of a provisioned broker.
     */
    status: orgProcedure
      .input(BrokerRefInput)
      .query(async ({ ctx, input }) => {
        const record = await findBrokerRecord(ctx, input.orgId, input.provisionedBrokerId);
        const mod = resolveModule(record.moduleId);
        const projectCtx = buildProjectContext({
          orgId: input.orgId,
          projectId: input.projectId,
          moduleId: record.moduleId,
          env: record.env as 'prod' | 'staging' | 'dev',
          subdomain: record.endpointHost ?? input.projectId,
          config: record.config,
        });
        const ref: ProvisionRef = { id: record.id };
        return mod.status(projectCtx, ref);
      }),

    /**
     * Health-check a running broker (liveness probe).
     */
    healthCheck: orgProcedure
      .input(BrokerRefInput)
      .query(async ({ ctx, input }) => {
        const record = await findBrokerRecord(ctx, input.orgId, input.provisionedBrokerId);
        const mod = resolveModule(record.moduleId);
        const projectCtx = buildProjectContext({
          orgId: input.orgId,
          projectId: input.projectId,
          moduleId: record.moduleId,
          env: record.env as 'prod' | 'staging' | 'dev',
          subdomain: record.endpointHost ?? input.projectId,
          config: record.config,
        });
        const ref: ProvisionRef = { id: record.id };
        return mod.healthCheck(projectCtx, ref);
      }),

    /**
     * Update broker configuration (re-deploys if necessary).
     */
    update: ownerAdminProcedure
      .input(
        BrokerRefInput.extend({
          config: z.record(z.unknown()),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const record = await findBrokerRecord(ctx, input.orgId, input.provisionedBrokerId);
        const mod = resolveModule(record.moduleId);

        const parsedConfig = mod.configSchema.safeParse(input.config);
        if (!parsedConfig.success) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: `Invalid config for module ${record.moduleId}: ${parsedConfig.error.message}`,
          });
        }

        const projectCtx = buildProjectContext({
          orgId: input.orgId,
          projectId: input.projectId,
          moduleId: record.moduleId,
          env: record.env as 'prod' | 'staging' | 'dev',
          subdomain: record.endpointHost ?? input.projectId,
          config: parsedConfig.data,
        });
        const ref: ProvisionRef = { id: record.id };
        const result = await mod.update(projectCtx, ref, parsedConfig.data);

        void writeAudit(ctx.prisma, {
          orgId: input.orgId,
          userId: ctx.userId,
          action: 'provisioning.broker.update',
          targetId: record.id,
          targetType: 'ProvisionedBroker',
        });

        return result;
      }),

    /**
     * Permanently remove a provisioned broker and all associated AWS resources.
     */
    deprovision: ownerAdminProcedure
      .input(BrokerRefInput)
      .mutation(async ({ ctx, input }) => {
        const record = await findBrokerRecord(ctx, input.orgId, input.provisionedBrokerId);
        const mod = resolveModule(record.moduleId);
        const projectCtx = buildProjectContext({
          orgId: input.orgId,
          projectId: input.projectId,
          moduleId: record.moduleId,
          env: record.env as 'prod' | 'staging' | 'dev',
          subdomain: record.endpointHost ?? input.projectId,
          config: record.config,
        });
        const ref: ProvisionRef = { id: record.id };
        await mod.deprovision(projectCtx, ref);

        void writeAudit(ctx.prisma, {
          orgId: input.orgId,
          userId: ctx.userId,
          action: 'provisioning.broker.deprovision',
          targetId: record.id,
          targetType: 'ProvisionedBroker',
        });

        return { success: true };
      }),
  }),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function findBrokerRecord(
  ctx: { prisma: typeof import('@controlai-web/db').prisma },
  orgId: string,
  provisionedBrokerId: string,
) {
  const record = await ctx.prisma.provisionedBroker.findUnique({
    where: { id: provisionedBrokerId },
  });

  if (!record || record.orgId !== orgId) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'Provisioned broker not found or access denied',
    });
  }

  return record;
}
