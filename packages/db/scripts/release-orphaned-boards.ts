/**
 * Maintenance script: release every board (IncomingDevice) that is still LINKED
 * to an ORPHANED Device back to the registration candidate pool (status = NEW,
 * linkedDeviceId = null). This is the bulk equivalent of the
 * `incomingDevice.resetOrphanedBinding` procedure (the canvas "바인딩 초기화"
 * button), applied DB-wide regardless of site-group broker scope.
 *
 * The ORPHANED Device row itself is preserved (audit trail), matching
 * resetOrphanedBinding semantics; only the board link is severed so the
 * physical board re-appears in incomingDevice.listClaimCandidates.
 *
 * Idempotent: re-running when no ORPHANED-linked board exists is a no-op.
 *
 * Run with:
 *   pnpm --filter @controlai-web/db db:release-orphaned-boards
 */

import { prisma } from '../src/index';

async function main() {
  const orphaned = await prisma.device.findMany({
    where: { registrationState: 'ORPHANED' },
    select: { deviceKey: true, realUuid: true },
  });

  console.log(`Found ${orphaned.length} ORPHANED device(s) to inspect.`);

  let boardsReleased = 0;

  for (const device of orphaned) {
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

      return linked ?? null;
    });

    if (releasedIncoming) {
      boardsReleased++;
      console.log(
        `[RELEASED] orphanedDeviceKey=${device.deviceKey} realUuid=${device.realUuid} releasedIncomingId=${releasedIncoming.id} hwid=${releasedIncoming.hwid}`,
      );
    } else {
      console.log(
        `[SKIP] orphanedDeviceKey=${device.deviceKey} realUuid=${device.realUuid} (no linked board)`,
      );
    }
  }

  console.log(`\nDone. { orphanedDevicesInspected: ${orphaned.length}, boardsReleased: ${boardsReleased} }`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
