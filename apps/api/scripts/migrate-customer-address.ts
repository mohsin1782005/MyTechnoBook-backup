// Section 4.1: additive schema change - Customer.address (optional).
// Same pattern as migrate-journal-entry-branch.ts: raw DDL over the
// Supabase session pooler works fine from this machine, it's specifically
// `prisma migrate` that hangs (see CLAUDE.md "Migration note").
// Run with: npx ts-node scripts/migrate-customer-address.ts
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  console.log('Adding Customer.address column...');
  await prisma.$executeRawUnsafe(
    `ALTER TABLE customers ADD COLUMN IF NOT EXISTS address TEXT;`,
  );
  console.log('Done.');

  const check = await prisma.$queryRawUnsafe<any[]>(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'customers' AND column_name = 'address';`,
  );
  console.log('Verification:', check);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
