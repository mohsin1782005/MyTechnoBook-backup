// Tier 2/3 #4: additive schema change for multi-currency CASH tendering -
// TenantCurrencyRate (the per-tenant accepted-alt-currency + rate config)
// and Order.tenderedCurrency/exchangeRateUsed/tenderedAmountInCurrency
// (the per-sale snapshot, all nullable - null means "paid in the tenant's
// own base currency", i.e. every existing order and every future
// same-currency sale, unchanged). Same session-pooler-DDL pattern as the
// other migrate-*.ts scripts.
// Run with: npx ts-node scripts/migrate-multi-currency.ts
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  console.log('1. Creating tenant_currency_rates table...');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS tenant_currency_rates (
      id TEXT PRIMARY KEY,
      "tenantId" TEXT NOT NULL REFERENCES tenants(id),
      "currencyCode" TEXT NOT NULL,
      "rateToBase" DECIMAL(18,6) NOT NULL,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP(3) NOT NULL
    );
  `);
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "tenant_currency_rates_tenantId_currencyCode_key" ON tenant_currency_rates ("tenantId", "currencyCode");`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "tenant_currency_rates_tenantId_idx" ON tenant_currency_rates ("tenantId");`,
  );

  console.log('2. Adding Order.tenderedCurrency / exchangeRateUsed / tenderedAmountInCurrency columns...');
  await prisma.$executeRawUnsafe(
    `ALTER TABLE orders ADD COLUMN IF NOT EXISTS "tenderedCurrency" TEXT;`,
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE orders ADD COLUMN IF NOT EXISTS "exchangeRateUsed" DECIMAL(18,6);`,
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE orders ADD COLUMN IF NOT EXISTS "tenderedAmountInCurrency" DECIMAL(14,2);`,
  );

  console.log('\nVerification:');
  const tableCheck = await prisma.$queryRawUnsafe<any[]>(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'tenant_currency_rates' ORDER BY ordinal_position;`,
  );
  console.table(tableCheck);

  const orderColsCheck = await prisma.$queryRawUnsafe<any[]>(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'orders' AND column_name IN ('tenderedCurrency', 'exchangeRateUsed', 'tenderedAmountInCurrency');`,
  );
  console.table(orderColsCheck);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
