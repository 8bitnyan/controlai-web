import { prisma } from '../src/index';

async function main() {
  const { bootstrapAdmin } = require('@controlai-web/api/lib/bootstrap-admin') as {
    bootstrapAdmin: (db: typeof prisma) => Promise<{ bootstrapped: Record<string, boolean> }>;
  };
  console.log('🌱 Seeding development database via bootstrapAdmin...');
  const result = await bootstrapAdmin(prisma);

  if (!process.env.ADMIN_EMAIL) {
    console.log('✅ Dev admin: admin@localhost.dev (password: devpassword)');
  } else {
    console.log(`✅ Admin: ${process.env.ADMIN_EMAIL}`);
  }

  console.log('✅ Bootstrap flags:', result.bootstrapped);
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
