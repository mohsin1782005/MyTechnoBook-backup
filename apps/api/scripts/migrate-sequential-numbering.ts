// Tier 2/3 #1: additive schema change for gapless sequential invoice/PO
// numbering - Tenant.nextOrderNumber/nextPoNumber (the atomic counters) and
// Order.orderNumber/PurchaseOrder.poNumber (the assigned, permanent
// numbers). Same session-pooler-DDL pattern as the other migrate-*.ts
// scripts.
//
// Backfill decision: every EXISTING order/PO also gets a real number,
// assigned in createdAt order per tenant (oldest = 1) rather than left
// null. A tax audit cares about the full historical run, not just
// documents issued from today onward - leaving old rows number-less would
// read as missing invoices, which is worse than not having sequential
// numbering at all. This preserves true chronological/issuance order, so
// the backfilled numbers are exactly what the tenant would have gotten had
// this feature existed from day one.
//
// Run with: npx ts-node scripts/migrate-sequential-numbering.ts
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  console.log('1. Adding Tenant.nextOrderNumber / nextPoNumber columns...');
  await prisma.$executeRawUnsafe(
    `ALTER TABLE tenants ADD COLUMN IF NOT EXISTS "nextOrderNumber" INTEGER NOT NULL DEFAULT 1;`,
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE tenants ADD COLUMN IF NOT EXISTS "nextPoNumber" INTEGER NOT NULL DEFAULT 1;`,
  );

  console.log('2. Adding Order.orderNumber / PurchaseOrder.poNumber columns...');
  await prisma.$executeRawUnsafe(
    `ALTER TABLE orders ADD COLUMN IF NOT EXISTS "orderNumber" TEXT;`,
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS "poNumber" TEXT;`,
  );

  console.log('3. Backfilling orderNumber for existing orders (oldest = 1, per tenant)...');
  await prisma.$executeRawUnsafe(`
    WITH numbered AS (
      SELECT id, ROW_NUMBER() OVER (PARTITION BY "tenantId" ORDER BY "createdAt" ASC, id ASC) AS rn
      FROM orders
      WHERE "orderNumber" IS NULL
    )
    UPDATE orders o
    SET "orderNumber" = 'INV-' || LPAD(numbered.rn::text, 6, '0')
    FROM numbered
    WHERE o.id = numbered.id;
  `);

  console.log('4. Backfilling poNumber for existing purchase orders (oldest = 1, per tenant)...');
  await prisma.$executeRawUnsafe(`
    WITH numbered AS (
      SELECT id, ROW_NUMBER() OVER (PARTITION BY "tenantId" ORDER BY "createdAt" ASC, id ASC) AS rn
      FROM purchase_orders
      WHERE "poNumber" IS NULL
    )
    UPDATE purchase_orders po
    SET "poNumber" = 'PO-' || LPAD(numbered.rn::text, 6, '0')
    FROM numbered
    WHERE po.id = numbered.id;
  `);

  console.log('5. Setting each tenant\'s counters to (existing count + 1)...');
  await prisma.$executeRawUnsafe(`
    UPDATE tenants t
    SET "nextOrderNumber" = COALESCE((SELECT COUNT(*) FROM orders o WHERE o."tenantId" = t.id), 0) + 1;
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE tenants t
    SET "nextPoNumber" = COALESCE((SELECT COUNT(*) FROM purchase_orders po WHERE po."tenantId" = t.id), 0) + 1;
  `);

  console.log('6. Creating unique indexes (tenantId, orderNumber) / (tenantId, poNumber)...');
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "orders_tenantId_orderNumber_key" ON orders ("tenantId", "orderNumber");`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "purchase_orders_tenantId_poNumber_key" ON purchase_orders ("tenantId", "poNumber");`,
  );

  console.log('\nVerification:');
  const tenantCounters = await prisma.$queryRawUnsafe<any[]>(
    `SELECT id, name, "nextOrderNumber", "nextPoNumber" FROM tenants ORDER BY "createdAt" ASC;`,
  );
  console.table(tenantCounters);

  const orderSample = await prisma.$queryRawUnsafe<any[]>(
    `SELECT "tenantId", "orderNumber", "createdAt" FROM orders ORDER BY "tenantId", "createdAt" ASC LIMIT 5;`,
  );
  console.log('Order sample (first 5 by createdAt):', orderSample);

  const poSample = await prisma.$queryRawUnsafe<any[]>(
    `SELECT "tenantId", "poNumber", "createdAt" FROM purchase_orders ORDER BY "tenantId", "createdAt" ASC LIMIT 5;`,
  );
  console.log('PO sample (first 5 by createdAt):', poSample);

  const nullOrderCount = await prisma.$queryRawUnsafe<any[]>(
    `SELECT COUNT(*)::int AS count FROM orders WHERE "orderNumber" IS NULL;`,
  );
  const nullPoCount = await prisma.$queryRawUnsafe<any[]>(
    `SELECT COUNT(*)::int AS count FROM purchase_orders WHERE "poNumber" IS NULL;`,
  );
  console.log('Orders still NULL (should be 0):', nullOrderCount[0].count);
  console.log('POs still NULL (should be 0):', nullPoCount[0].count);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
