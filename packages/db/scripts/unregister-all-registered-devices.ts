/**
 * One-time script: revert every REGISTERED Device to UNREGISTERED and
 * release its linked IncomingDevice board back to NEW.
 *
 * Idempotent: re-running when no REGISTERED devices exist is a no-op.
 *
 * Run with:
 *   pnpm --filter @controlai-web/db db:unregister-all
 */

import { prisma } from '../src/index';

async function main() {
  const registered = await prisma.device.findMany({
    where: { registrationState: 'REGISTERED' },
    select: { deviceKey: true, realUuid: true },
  });

  console.log(`Found ${registered.length} REGISTERED device(s) to unregister.`);

  let devicesUnregistered = 0;
  let boardsReleased = 0;

  for (const device of registered) {
    const releasedIncoming = await prisma.$transaction(async (tx) => {
      const linked = await tx.incomingDevice.findUnique({
        where: { linkedDeviceId: device.deviceKey },
      });

      if (linked) {
        await tx.incomingDevice.update({
          where: { id: linked.id },
          data: { status: 'NEW', linkedDeviceId: null },
        });
      }

      await tx.device.update({
        where: { deviceKey: device.deviceKey },
        data: {
          registrationState: 'UNREGISTERED',
          realUuid: null,
          registeredAt: null,
          registeredByUserId: null,
        },
      });

      return linked ?? null;
    });

    devicesUnregistered++;

    if (releasedIncoming) {
      boardsReleased++;
      console.log(
        `[UNREGISTERED+RELEASED] deviceKey=${device.deviceKey} priorRealUuid=${device.realUuid} releasedIncomingId=${releasedIncoming.id}`,
      );
    } else {
      console.log(
        `[UNREGISTERED] deviceKey=${device.deviceKey} priorRealUuid=${device.realUuid} (no linked board)`,
      );
    }
  }

  console.log(`\nDone. { devicesUnregistered: ${devicesUnregistered}, boardsReleased: ${boardsReleased} }`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
