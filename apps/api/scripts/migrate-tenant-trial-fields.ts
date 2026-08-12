// Section 6.1: additive schema change - Tenant.trialEndsAt (set only for the
// self-service trial signup path) and Tenant.upgradeRequestedAt (minimal
// placeholder for "the owner clicked Request Upgrade" on the trial-gate
// popup - a real request-tracking flow is 6.4/6.5's job, not this one).
// Same session-pooler-DDL pattern as the other migrate-*.ts scripts.
// Run with: npx ts-node scripts/migrate-tenant-trial-fields.ts
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  console.log('Adding Tenant.trialEndsAt and Tenant.upgradeRequestedAt columns...');
  await prisma.$executeRawUnsafe(
    `ALTER TABLE tenants ADD COLUMN IF NOT EXISTS "trialEndsAt" TIMESTAMP(3);`,
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE tenants ADD COLUMN IF NOT EXISTS "upgradeRequestedAt" TIMESTAMP(3);`,
  );
  console.log('Done.');

  const check = await prisma.$queryRawUnsafe<any[]>(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'tenants' AND column_name IN ('trialEndsAt', 'upgradeRequestedAt');`,
  );
  console.log('Verification:', check);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
