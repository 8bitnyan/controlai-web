import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
const rows = await p.deviceTypeVersion.findMany({ where: { deviceTypeId: { in: ['daejak-main-v1','daejak-vm'] } }, orderBy: [{ deviceTypeId:'asc' },{ version:'asc' }] });
for (const r of rows) {
  console.log(`\n=== ${r.deviceTypeId} v${r.version} ===`);
  console.log(JSON.stringify(r.manifest?.ports ?? [], null, 2));
}
await p.$disconnect();
