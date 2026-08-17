// Perf-trim plan (Section A1): purely additive composite index on Order for
// the dashboard analytics queries (getSalesSummary, getRevenueTrend,
// getTopProducts, getHourlySales, getCogs, getOrders) which all filter by
// tenantId + status + a createdAt range. Alongside, not replacing, the
// existing single-column tenantId/branchId/createdAt indexes - no query code
// changes anywhere. Same session-pooler-DDL pattern as the other
// migrate-*.ts scripts (prisma migrate dev is not used - see CLAUDE.md rule 2).
// Run with: npx ts-node scripts/migrate-orders-analytics-index.ts
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  console.log('Creating orders_tenantId_status_createdAt_idx...');
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "orders_tenantId_status_createdAt_idx" ON orders ("tenantId", status, "createdAt");`,
  );
  console.log('Done.');

  const check = await prisma.$queryRawUnsafe<any[]>(
    `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'orders' ORDER BY indexname;`,
  );
  console.log('Verification - all indexes on orders:', check);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
