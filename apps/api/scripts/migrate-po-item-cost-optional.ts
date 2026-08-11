// Section 4.5: PurchaseOrderItem.unitCost/subtotal become nullable - cost is
// sometimes unknown when a PO is raised, filled in later at receive time.
// Additive/relaxing change only (DROP NOT NULL, no data touched, no column
// removed) - same session-pooler-DDL pattern as the other migrate-*.ts
// scripts in this folder.
// Run with: npx ts-node scripts/migrate-po-item-cost-optional.ts
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  console.log('Dropping NOT NULL on purchase_order_items.unitCost/subtotal...');
  await prisma.$executeRawUnsafe(
    `ALTER TABLE purchase_order_items ALTER COLUMN "unitCost" DROP NOT NULL;`,
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE purchase_order_items ALTER COLUMN "subtotal" DROP NOT NULL;`,
  );
  console.log('Done.');

  const check = await prisma.$queryRawUnsafe<any[]>(
    `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'purchase_order_items' AND column_name IN ('unitCost', 'subtotal');`,
  );
  console.log('Verification:', check);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
