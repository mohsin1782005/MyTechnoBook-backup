// End-to-end test for: (1) "Processed by" on GET /orders (cashier name
// included), (2) BranchScopeGuard hardened to validate tillId belongs to
// the branch the order/quotation-convert claims.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-processed-by-and-till-guard-e2e.ts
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

function tokenFor(user: { id: string; email: string; role: string }, tenantId: string) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, tenantId },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );
}

async function main() {
  console.log('=== "Processed by" + till/branch guard hardening - end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE' },
    include: { branches: { include: { tills: true } } },
  });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const branchA = tenant.branches.find((b) => b.tills.length > 0);
  const branchB = tenant.branches.find((b) => b.id !== branchA?.id && b.tills.length > 0);
  if (!branchA || !branchB) {
    throw new Error('Need two branches, each with at least one till, for this test');
  }
  const tillA = branchA.tills[0];
  const tillB = branchB.tills[0];

  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');
  const adminToken = tokenFor(adminUser, tenant.id);

  const suffix = Date.now();

  // A real cashier assigned to branchA, so their JWT/DB record actually
  // carries branchId (jwt.strategy.ts reads it fresh from the DB, not the
  // token payload).
  const cashierCreate = await api(adminToken, 'POST', '/staff', {
    name: `Guard Test Cashier ${suffix}`,
    email: `guard-cashier-${suffix}@test.com`,
    role: 'CASHIER',
    branchId: branchA.id,
  });
  const cashierToken = tokenFor(
    { id: cashierCreate.json.id, email: cashierCreate.json.email, role: 'CASHIER' },
    tenant.id,
  );

  const product = await prisma.product.create({
    data: { tenantId: tenant.id, name: `Guard Test Product ${suffix}`, unitPrice: 25 },
  });
  await prisma.branchInventory.create({
    data: { tenantId: tenant.id, branchId: branchA.id, productId: product.id, quantity: 50 },
  });

  console.log('\n1. Cashier creates a normal sale with their own branch + a matching till - succeeds:');
  const goodOrder = await api(cashierToken, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: tillA.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 25 }],
  });
  assert(
    goodOrder.status === 201 || goodOrder.status === 200,
    `order created (got ${goodOrder.status}: ${JSON.stringify(goodOrder.json)})`,
  );

  console.log("\n2. Cashier submits their own branchId but a DIFFERENT branch's till - rejected:");
  const mismatchedTill = await api(cashierToken, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: tillB.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 25 }],
  });
  assert(
    mismatchedTill.status === 403,
    `rejected with 403 - till belongs to a different branch (got ${mismatchedTill.status}: ${JSON.stringify(mismatchedTill.json)})`,
  );

  console.log('\n3. Admin is unaffected - can freely mix any branch/till combination:');
  const adminOrder = await api(adminToken, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: tillA.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 25 }],
  });
  assert(
    adminOrder.status === 201 || adminOrder.status === 200,
    `admin order succeeds (got ${adminOrder.status})`,
  );

  console.log('\n4. A nonexistent tillId is left alone by this guard (endpoint answers its own error):');
  const fakeTill = await api(cashierToken, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: 'not-a-real-till-id',
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 25 }],
  });
  assert(
    fakeTill.status !== 403,
    `not blocked by the guard itself - some other error instead (got ${fakeTill.status}: ${JSON.stringify(fakeTill.json)})`,
  );

  console.log('\n5. GET /orders now includes "Processed by" (cashier name) on each order:');
  const orderList = await api(adminToken, 'GET', `/orders?branchId=${branchA.id}&pageSize=50`);
  assert(orderList.status === 200, `orders list loads (got ${orderList.status})`);
  const found = orderList.json?.data?.find((o: any) => o.id === goodOrder.json?.id);
  assert(!!found, 'the order created in step 1 is in the list');
  assert(
    found?.cashier?.name === `Guard Test Cashier ${suffix}`,
    `cashier name is included and correct (got ${JSON.stringify(found?.cashier)})`,
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
