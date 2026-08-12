// Section 6.5: additive schema change - Tenant.deletedAt, the soft-delete
// marker for the Super Admin "Demo Businesses" Delete action (same pattern
// as the existing User.deletedAt for ex-staff). Same session-pooler-DDL
// pattern as the other migrate-*.ts scripts.
// Run with: npx ts-node scripts/migrate-tenant-deleted-at.ts
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  console.log('Adding Tenant.deletedAt column...');
  await prisma.$executeRawUnsafe(
    `ALTER TABLE tenants ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);`,
  );
  console.log('Done.');

  const check = await prisma.$queryRawUnsafe<any[]>(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'tenants' AND column_name = 'deletedAt';`,
  );
  console.log('Verification:', check);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
