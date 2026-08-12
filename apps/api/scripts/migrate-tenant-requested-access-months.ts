// Section 6.4: additive schema change - Tenant.requestedAccessMonths, the
// rough 6/12/24-month duration picked on an upgrade/renewal request. Same
// session-pooler-DDL pattern as the other migrate-*.ts scripts.
// Run with: npx ts-node scripts/migrate-tenant-requested-access-months.ts
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  console.log('Adding Tenant.requestedAccessMonths column...');
  await prisma.$executeRawUnsafe(
    `ALTER TABLE tenants ADD COLUMN IF NOT EXISTS "requestedAccessMonths" INTEGER;`,
  );
  console.log('Done.');

  const check = await prisma.$queryRawUnsafe<any[]>(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'tenants' AND column_name = 'requestedAccessMonths';`,
  );
  console.log('Verification:', check);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
