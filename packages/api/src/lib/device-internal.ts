import { TRPCError } from '@trpc/server';
import { assertKnownDeviceType, getDeviceType } from '@controlai-web/shared-types';
import type { Device, PrismaClient, Prisma } from '@controlai-web/db';
import { writeAudit } from './audit-writer';

type CreateDeviceInternalArgs = {
  orgId: string;
  userId?: string | null;
  siteId: string;
  canvasNodeId: string;
  deviceTypeId: string;
  parentDeviceKey?: string | null;
  config?: Prisma.InputJsonValue;
  portBindings?: Prisma.InputJsonValue;
  shadowUuid?: string | null;
  simulationDesired?: boolean;
};

export async function createDeviceInternal(
  args: CreateDeviceInternalArgs,
  db: PrismaClient,
): Promise<Device> {
  try {
    assertKnownDeviceType(args.deviceTypeId);
  } catch {
    throw new TRPCError({ code: 'BAD_REQUEST', message: `Unknown device-type: ${args.deviceTypeId}` });
  }

  if (args.parentDeviceKey) {
    const parent = await db.device.findUnique({ where: { deviceKey: args.parentDeviceKey } });
    if (!parent || parent.siteId !== args.siteId) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'parentDeviceKey must be in same siteGroup' });
    }
  }

  const existing = await db.device.findUnique({
    where: {
      siteId_canvasNodeId: {
        siteId: args.siteId,
        canvasNodeId: args.canvasNodeId,
      },
    },
  });
  if (existing) {
    throw new TRPCError({ code: 'CONFLICT', message: 'canvasNodeId already exists in siteGroup' });
  }

  const row = await db.device.create({
    
    data: {
      siteId: args.siteId,
      canvasNodeId: args.canvasNodeId,
      deviceTypeId: args.deviceTypeId,
      deviceTypePinnedVersion:
        (getDeviceType(args.deviceTypeId) as { currentVersion?: string } | undefined)?.currentVersion ?? '',
      parentDeviceKey: args.parentDeviceKey ?? null,
      config: (args.config ?? {}) as Prisma.InputJsonValue,
      portBindings: args.portBindings,
      shadowUuid: args.shadowUuid ?? crypto.randomUUID(),
      simulationDesired: args.simulationDesired ?? true,
      registrationState: 'UNREGISTERED',
    },
  });

  void writeAudit(db, {
    orgId: args.orgId,
    userId: args.userId,
    action: 'device.create',
    targetId: row.deviceKey,
    targetType: 'Device',
  });

  return row;
}

/**
 * Idempotent wrapper around createDeviceInternal.
 * - If a Device row already exists at (siteId, canvasNodeId), returns immediately
 *   without modifying it (preserves registrationState, simulationDesired, etc.).
 * - If the deviceTypeId is unknown (BAD_REQUEST from createDeviceInternal), skips
 *   gracefully so one bad node never aborts a whole save/apply.
 * - All other errors propagate normally.
 */
export async function ensureDeviceRowForNode(args: {
  orgId: string;
  userId?: string | null;
  siteId: string;
  canvasNodeId: string;
  deviceTypeId: string;
  parentDeviceKey?: string | null;
  config?: Prisma.InputJsonValue;
  simulationDesired?: boolean;
  db: PrismaClient;
}): Promise<{ created: boolean }> {
  const existing = await args.db.device.findUnique({
    where: { siteId_canvasNodeId: { siteId: args.siteId, canvasNodeId: args.canvasNodeId } },
    select: { deviceKey: true },
  });
  if (existing) return { created: false };

  try {
    await createDeviceInternal(
      {
        orgId: args.orgId,
        userId: args.userId,
        siteId: args.siteId,
        canvasNodeId: args.canvasNodeId,
        deviceTypeId: args.deviceTypeId,
        parentDeviceKey: args.parentDeviceKey ?? null,
        config: args.config,
        simulationDesired: args.simulationDesired ?? true,
      },
      args.db,
    );
    return { created: true };
  } catch (err) {
    if (err instanceof TRPCError && err.code === 'BAD_REQUEST') {
      // Unknown deviceTypeId — skip gracefully; do not abort caller.
      return { created: false };
    }
    throw err;
  }
}

export async function unregisterDeviceInternal(args: {
  deviceKey: string;
  db: PrismaClient;
  orgId: string;
  userId?: string | null;
}): Promise<void> {
  const row = await args.db.device.findUnique({ where: { deviceKey: args.deviceKey } });
  if (!row) throw new TRPCError({ code: 'NOT_FOUND', message: 'Device not found' });

  if (row.registrationState !== 'REGISTERED') {
    throw new TRPCError({ code: 'CONFLICT', message: 'Only REGISTERED devices can be unregistered' });
  }

  const priorRealUuid = row.realUuid;

  const releasedIncoming = await args.db.$transaction(async (tx) => {
    const linked = await tx.incomingDevice.findUnique({ where: { linkedDeviceId: args.deviceKey } });
    if (linked) {
      await tx.incomingDevice.update({
        where: { id: linked.id },
        data: { status: 'NEW', linkedDeviceId: null },
      });
    }
    await tx.device.update({
      where: { deviceKey: args.deviceKey },
      data: {
        registrationState: 'UNREGISTERED',
        realUuid: null,
        registeredAt: null,
        registeredByUserId: null,
      },
    });
    return linked ?? null;
  });

  if (releasedIncoming) {
    void writeAudit(args.db, {
      orgId: args.orgId,
      userId: args.userId,
      action: 'device.unregister-released',
      targetId: args.deviceKey,
      targetType: 'Device',
      metadata: {
        priorRealUuid,
        releasedIncomingId: releasedIncoming.id,
        releasedHwid: releasedIncoming.hwid,
      },
    });
  } else {
    void writeAudit(args.db, {
      orgId: args.orgId,
      userId: args.userId,
      action: 'device.unregister',
      targetId: args.deviceKey,
      targetType: 'Device',
    });
  }
}

export async function deleteDeviceInternal(args: {
  deviceKey: string;
  db: PrismaClient;
  orgId: string;
  userId?: string | null;
}): Promise<void> {
  const row = await args.db.device.findUnique({ where: { deviceKey: args.deviceKey } });
  if (!row) throw new TRPCError({ code: 'NOT_FOUND', message: 'Device not found' });

  if (row.registrationState === 'REGISTERED') {
    // Soft-archive registered devices to ORPHANED so their history and links are preserved.
    await args.db.device.update({
      where: { deviceKey: args.deviceKey },
      data: { registrationState: 'ORPHANED' },
    });
    void writeAudit(args.db, {
      orgId: args.orgId,
      userId: args.userId,
      action: 'device.soft-archive',
      targetId: args.deviceKey,
      targetType: 'Device',
    });
  } else {
    // Hard-delete unregistered (and orphaned) devices — no live bindings to preserve.
    await args.db.device.delete({ where: { deviceKey: args.deviceKey } });
    void writeAudit(args.db, {
      orgId: args.orgId,
      userId: args.userId,
      action: 'device.delete-hard',
      targetId: args.deviceKey,
      targetType: 'Device',
    });
  }
}
