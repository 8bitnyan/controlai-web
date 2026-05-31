import type { PrismaClient } from '@controlai-web/db';
import { descendantsOfPool } from './pool-descendants';

type PrismaLike = Pick<PrismaClient, 'device' | 'broker'>;

export type LinkCandidate = {
  deviceKey: string;
  siteId: string;
  deviceTypeId: string;
  shadowUuid: string | null;
  createdAt: Date;
};

export async function listUnregisteredDevicesInPool(
  rootBrokerId: string,
  opts: { siteId?: string; deviceTypeId?: string },
  prisma: PrismaLike,
): Promise<LinkCandidate[]> {
  const descendantBrokerIds = await descendantsOfPool(rootBrokerId, prisma);

  const rows = await prisma.device.findMany({
    where: {
      registrationState: 'UNREGISTERED',
      realUuid: null,
      site: {
        brokers: {
          some: {
            id: {
              in: descendantBrokerIds,
            },
          },
        },
      },
      ...(opts.siteId ? { siteId: opts.siteId } : {}),
      ...(opts.deviceTypeId ? { deviceTypeId: opts.deviceTypeId } : {}),
    },
    select: {
      deviceKey: true,
      siteId: true,
      deviceTypeId: true,
      shadowUuid: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });
  return rows;
}
