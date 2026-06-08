import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TRPCError } from '@trpc/server';
import { deleteDeviceInternal, unregisterDeviceInternal } from '../device-internal';

// ─── Mock harness ─────────────────────────────────────────────────────────────

function makePrisma(overrides: {
  deviceRow?: object | null;
  linkedIncoming?: object | null;
} = {}) {
  const tx = {
    incomingDevice: {
      findUnique: vi.fn().mockResolvedValue(overrides.linkedIncoming ?? null),
      update: vi.fn().mockResolvedValue({}),
    },
    device: {
      delete: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
  };

  return {
    device: {
      findUnique: vi.fn().mockResolvedValue(overrides.deviceRow ?? null),
      delete: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
    auditLog: {
      create: vi.fn().mockResolvedValue({}),
    },
    $transaction: vi.fn((fn: (txClient: typeof tx) => Promise<unknown>) => fn(tx)),
    __tx: tx,
  } as any;
}

const BASE_ARGS = {
  deviceKey: 'dev-1',
  orgId: 'org-1',
  userId: 'user-1',
} as const;

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('deleteDeviceInternal', () => {
  beforeEach(() => vi.clearAllMocks());

  it('throws NOT_FOUND when the device row does not exist', async () => {
    const db = makePrisma({ deviceRow: null });
    await expect(deleteDeviceInternal({ ...BASE_ARGS, db })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.device.delete).not.toHaveBeenCalled();
  });

  it('REGISTERED device: soft-archives to ORPHANED (preserves history + links)', async () => {
    const db = makePrisma({
      deviceRow: { deviceKey: 'dev-1', registrationState: 'REGISTERED', realUuid: 'uuid-hw-1' },
    });

    await deleteDeviceInternal({ ...BASE_ARGS, db });

    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.device.update).toHaveBeenCalledWith({
      where: { deviceKey: 'dev-1' },
      data: { registrationState: 'ORPHANED' },
    });
    expect(db.device.delete).not.toHaveBeenCalled();

    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'device.soft-archive' }),
      }),
    );
  });

  it('UNREGISTERED device: hard-deletes without touching IncomingDevice', async () => {
    const db = makePrisma({
      deviceRow: { deviceKey: 'dev-1', registrationState: 'UNREGISTERED', realUuid: null },
    });

    await deleteDeviceInternal({ ...BASE_ARGS, db });

    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.device.delete).toHaveBeenCalledWith({ where: { deviceKey: 'dev-1' } });
    expect(db.device.update).not.toHaveBeenCalled();

    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'device.delete-hard' }),
      }),
    );
  });

  it('RS-485 parent deletion: only the targeted device is affected; DB cascade handles children', async () => {
    // onDelete:SetNull on parentDeviceKey is handled at the Prisma schema level.
    // deleteDeviceInternal only operates on the one requested device key.
    const db = makePrisma({
      deviceRow: { deviceKey: 'parent-dev', registrationState: 'UNREGISTERED', realUuid: null },
    });

    await deleteDeviceInternal({ ...BASE_ARGS, deviceKey: 'parent-dev', db });

    expect(db.device.delete).toHaveBeenCalledOnce();
    expect(db.device.delete).toHaveBeenCalledWith({ where: { deviceKey: 'parent-dev' } });
    expect(db.device.findUnique).toHaveBeenCalledOnce(); // initial row lookup only
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe('unregisterDeviceInternal', () => {
  beforeEach(() => vi.clearAllMocks());

  it('throws NOT_FOUND when the device row does not exist', async () => {
    const db = makePrisma({ deviceRow: null });
    await expect(unregisterDeviceInternal({ ...BASE_ARGS, db })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('throws CONFLICT when device is not REGISTERED', async () => {
    const db = makePrisma({
      deviceRow: { deviceKey: 'dev-1', registrationState: 'UNREGISTERED', realUuid: null },
    });
    await expect(unregisterDeviceInternal({ ...BASE_ARGS, db })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Only REGISTERED devices can be unregistered',
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('REGISTERED device with linked board: releases board and reverts device to UNREGISTERED', async () => {
    const db = makePrisma({
      deviceRow: { deviceKey: 'dev-1', registrationState: 'REGISTERED', realUuid: 'uuid-hw-1' },
      linkedIncoming: { id: 'in-1', hwid: 'HW-1', status: 'LINKED', linkedDeviceId: 'dev-1' },
    });

    await unregisterDeviceInternal({ ...BASE_ARGS, db });

    expect(db.$transaction).toHaveBeenCalledOnce();

    // Board released back to NEW
    expect(db.__tx.incomingDevice.update).toHaveBeenCalledWith({
      where: { id: 'in-1' },
      data: { status: 'NEW', linkedDeviceId: null },
    });

    // Device reverted
    expect(db.__tx.device.update).toHaveBeenCalledWith({
      where: { deviceKey: 'dev-1' },
      data: { registrationState: 'UNREGISTERED', realUuid: null, registeredAt: null, registeredByUserId: null },
    });

    // Audit records release
    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'device.unregister-released',
          metadata: expect.objectContaining({
            priorRealUuid: 'uuid-hw-1',
            releasedIncomingId: 'in-1',
            releasedHwid: 'HW-1',
          }),
        }),
      }),
    );
  });

  it('REGISTERED device with no linked board: reverts device without touching IncomingDevice', async () => {
    const db = makePrisma({
      deviceRow: { deviceKey: 'dev-1', registrationState: 'REGISTERED', realUuid: 'uuid-hw-2' },
      linkedIncoming: null,
    });

    await unregisterDeviceInternal({ ...BASE_ARGS, db });

    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(db.__tx.incomingDevice.update).not.toHaveBeenCalled();
    expect(db.__tx.device.update).toHaveBeenCalledWith({
      where: { deviceKey: 'dev-1' },
      data: { registrationState: 'UNREGISTERED', realUuid: null, registeredAt: null, registeredByUserId: null },
    });

    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'device.unregister' }),
      }),
    );
  });
});
