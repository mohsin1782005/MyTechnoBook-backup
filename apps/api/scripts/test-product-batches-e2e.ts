// End-to-end test for Batch/Expiry Tracking. Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-product-batches-e2e.ts
import { PrismaClient } from '@prisma/client';
import * as jwt from 'jsonwebtoken';
import 'dotenv/config';

const prisma = new PrismaClient();
const BASE_URL = 'http://localhost:3000';

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    passed++;
    console.log(`  PASS: ${message}`);
  } else {
    failed++;
    console.log(`  FAIL: ${message}`);
  }
}

async function api(token: string, method: string, path: string, body?: any) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

function daysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

async function main() {
  console.log('=== Batch/Expiry Tracking end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' }, include: { branches: true } });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const branch = tenant.branches[0];
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');

  const token = jwt.sign(
    { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );

  const suffix = Date.now();
  const product = await prisma.product.create({
    data: { tenantId: tenant.id, name: `Batch Test Product ${suffix}`, sku: `BATCH-${suffix}`, unitPrice: 20 },
  });

  console.log('--- Test 1: create batches with different expiry dates ---');
  const soonBatchRes = await api(token, 'POST', '/product-batches', {
    productId: product.id,
    branchId: branch.id,
    batchNumber: `EXP-SOON-${suffix}`,
    quantity: 10,
    expiryDate: daysFromNow(5),
  });
  assert(soonBatchRes.status === 201, `Batch expiring in 5 days created - status ${soonBatchRes.status}`);
  const soonBatch = soonBatchRes.json;

  const farBatchRes = await api(token, 'POST', '/product-batches', {
    productId: product.id,
    branchId: branch.id,
    batchNumber: `EXP-FAR-${suffix}`,
    quantity: 20,
    expiryDate: daysFromNow(90),
  });
  assert(farBatchRes.status === 201, `Batch expiring in 90 days created - status ${farBatchRes.status}`);

  const zeroQtyRes = await api(token, 'POST', '/product-batches', {
    productId: product.id,
    branchId: branch.id,
    batchNumber: `BAD-${suffix}`,
    quantity: 0,
  });
  assert(zeroQtyRes.status === 400, `Zero-quantity batch rejected - status ${zeroQtyRes.status}`);

  const dbBatches = await prisma.productBatch.findMany({ where: { productId: product.id } });
  assert(dbBatches.length === 2, `Exactly 2 batches persisted in DB (got ${dbBatches.length})`);

  console.log('\n--- Test 2: expiring-soon filter (default 30 days) ---');
  const expiringRes = await api(token, 'GET', '/product-batches/expiring-soon?days=30');
  const expiringIds = (expiringRes.json as any[]).map((b) => b.id);
  assert(expiringRes.status === 200, `expiring-soon endpoint returns 200 (got ${expiringRes.status})`);
  assert(expiringIds.includes(soonBatch.id), 'Batch expiring in 5 days appears in 30-day expiring-soon list');
  assert(!expiringIds.includes(farBatchRes.json.id), 'Batch expiring in 90 days does NOT appear in 30-day expiring-soon list');

  console.log('\n--- Test 3: quantity adjustment ---');
  const adjustDownRes = await api(token, 'POST', `/product-batches/${soonBatch.id}/adjust`, { delta: -4 });
  assert(adjustDownRes.status === 201, `Adjust -4 succeeds - status ${adjustDownRes.status}`);

  const dbBatchAfterAdjust = await prisma.productBatch.findUnique({ where: { id: soonBatch.id } });
  assert(dbBatchAfterAdjust?.quantity === 6, `DB quantity is 6 after -4 adjustment (got ${dbBatchAfterAdjust?.quantity})`);

  const overAdjustRes = await api(token, 'POST', `/product-batches/${soonBatch.id}/adjust`, { delta: -100 });
  assert(overAdjustRes.status === 400, `Adjustment that would go negative rejected - status ${overAdjustRes.status}`);

  const dbBatchAfterRejectedAdjust = await prisma.productBatch.findUnique({ where: { id: soonBatch.id } });
  assert(dbBatchAfterRejectedAdjust?.quantity === 6, `DB quantity still 6 after rejected adjustment (got ${dbBatchAfterRejectedAdjust?.quantity})`);

  console.log('\n--- Test 4: delete ---');
  const deleteRes = await api(token, 'DELETE', `/product-batches/${soonBatch.id}`);
  assert(deleteRes.status === 200, `Delete succeeds - status ${deleteRes.status}`);
  const dbAfterDelete = await prisma.productBatch.findUnique({ where: { id: soonBatch.id } });
  assert(dbAfterDelete === null, 'Deleted batch no longer exists in DB');

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
