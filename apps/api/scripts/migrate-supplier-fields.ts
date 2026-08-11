// Section 4.2: additive schema change - Supplier.contactPerson and
// Supplier.paymentTerms (both optional). Supplier.address already existed
// from an earlier pass, confirmed via schema read before writing this.
// Same session-pooler-DDL pattern as migrate-customer-address.ts.
// Run with: npx ts-node scripts/migrate-supplier-fields.ts
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  console.log('Adding Supplier.contactPerson and Supplier.paymentTerms columns...');
  await prisma.$executeRawUnsafe(
    `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS "contactPerson" TEXT;`,
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS "paymentTerms" TEXT;`,
  );
  console.log('Done.');

  const check = await prisma.$queryRawUnsafe<any[]>(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'suppliers' AND column_name IN ('contactPerson', 'paymentTerms');`,
  );
  console.log('Verification:', check);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
