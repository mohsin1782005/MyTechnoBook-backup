// End-to-end test for the Returns & Refunds flow. Requires the dev server running
// (npm run start:dev) on localhost:3000. Mints its own JWT (bypassing Supabase login)
// for an existing ACTIVE tenant's ADMIN user, creates fresh fixtures (product, stock,
// customer, orders) each run, then drives the real API while asserting on live DB state.
// Run with: npx ts-node scripts/test-returns-e2e.ts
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

async function api(
  token: string,
  method: string,
  path: string,
  body?: any,
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function getStock(branchId: string, productId: string): Promise<number> {
  const row = await prisma.branchInventory.findUnique({
    where: { branchId_productId: { branchId, productId } },
  });
  return row ? row.quantity : 0;
}

async function main() {
  console.log('=== Returns & Refunds end-to-end test ===\n');

  console.log('--- Setup ---');
  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE', branches: { some: {} } },
    include: { branches: { include: { tills: true } } },
  });
  if (!tenant) throw new Error('No ACTIVE tenant with a branch found - cannot run test');

  const branch = tenant.branches.find((b) => b.tills.length > 0) ?? tenant.branches[0];
  if (!branch) throw new Error('Tenant has no branch - cannot run test');

  let till = branch.tills[0];
  if (!till) {
    till = await prisma.till.create({
      data: { tenantId: tenant.id, branchId: branch.id, label: 'Test Till' },
    });
  }

  const adminUser = await prisma.user.findFirst({
    where: { tenantId: tenant.id, role: 'ADMIN' },
  });
  if (!adminUser) throw new Error('Tenant has no ADMIN user - cannot run test');

  const token = jwt.sign(
    { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );

  console.log(`  Using tenant: ${tenant.name} (${tenant.id})`);
  console.log(`  Using branch: ${branch.name} (${branch.id})`);
  console.log(`  Using admin user: ${adminUser.email}`);

  const suffix = Date.now();
  const product = await prisma.product.create({
    data: {
      tenantId: tenant.id,
      name: `Return Test Product ${suffix}`,
      sku: `RET-TEST-${suffix}`,
      unitPrice: 100,
    },
  });

  const STARTING_STOCK = 20;
  await prisma.branchInventory.create({
    data: { tenantId: tenant.id, branchId: branch.id, productId: product.id, quantity: STARTING_STOCK },
  });

  console.log(`  Created test product ${product.id}, seeded ${STARTING_STOCK} units at branch`);

  await api(token, 'POST', '/accounting/chart-of-accounts/seed');

  const customerRes = await api(token, 'POST', '/customers', {
    name: `Return Test Customer ${suffix}`,
    creditLimit: 5000,
  });
  const customer = customerRes.json;
  console.log(`  Created test customer ${customer.id}`);

  // --- Order A: CASH sale, quantity 5 ---
  const orderARes = await api(token, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 5, unitPrice: 100 }],
  });
  const orderA = orderARes.json;
  assert(orderARes.status === 201 || orderARes.status === 200, `Order A (CASH, qty 5) created - status ${orderARes.status}`);
  console.log(`  Order A: ${orderA?.id}`);

  const stockAfterOrderA = await getStock(branch.id, product.id);
  assert(stockAfterOrderA === STARTING_STOCK - 5, `Stock decremented after Order A (expected ${STARTING_STOCK - 5}, got ${stockAfterOrderA})`);

  // --- Order B: CREDIT sale, quantity 4 ---
  const orderBRes = await api(token, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CREDIT',
    customerId: customer.id,
    items: [{ productId: product.id, quantity: 4, unitPrice: 100 }],
  });
  const orderB = orderBRes.json;
  assert(orderBRes.status === 201 || orderBRes.status === 200, `Order B (CREDIT, qty 4) created - status ${orderBRes.status}`);
  console.log(`  Order B: ${orderB?.id}`);

  const stockAfterOrderB = await getStock(branch.id, product.id);
  assert(stockAfterOrderB === STARTING_STOCK - 5 - 4, `Stock decremented after Order B (expected ${STARTING_STOCK - 9}, got ${stockAfterOrderB})`);

  const customerLedgerBefore = await prisma.customerLedgerEntry.findFirst({
    where: { customerId: customer.id },
    orderBy: { createdAt: 'desc' },
  });
  const balanceAfterCreditSale = customerLedgerBefore ? Number(customerLedgerBefore.runningBalance) : 0;
  assert(balanceAfterCreditSale === 400, `Customer owes 400 after credit sale (got ${balanceAfterCreditSale})`);

  // ============================================================
  console.log('\n--- Test 1: partial return on Order A (CASH), qty 2 of 5 ---');
  const return1Res = await api(token, 'POST', '/returns', {
    orderId: orderA.id,
    reason: 'Customer changed mind',
    items: [{ productId: product.id, quantity: 2 }],
  });
  assert(return1Res.status === 201 || return1Res.status === 200, `Return created (PENDING) - status ${return1Res.status}`);
  const return1 = return1Res.json;

  await api(token, 'POST', `/returns/${return1.id}/approve`);
  const complete1Res = await api(token, 'POST', `/returns/${return1.id}/complete`);
  assert(complete1Res.status === 201 || complete1Res.status === 200, `Return completed - status ${complete1Res.status}: ${JSON.stringify(complete1Res.json)}`);

  const stockAfterReturn1 = await getStock(branch.id, product.id);
  assert(
    stockAfterReturn1 === stockAfterOrderB + 2,
    `Stock restocked at correct branch after return 1 (expected ${stockAfterOrderB + 2}, got ${stockAfterReturn1})`,
  );

  const movement1 = await prisma.inventoryMovement.findFirst({
    where: { referenceId: return1.id, movementType: 'RETURN' },
  });
  assert(!!movement1, 'InventoryMovement logged with type RETURN for return 1');
  assert(movement1?.quantity === 2, `InventoryMovement quantity is +2 (got ${movement1?.quantity})`);
  assert(movement1?.branchId === branch.id, 'InventoryMovement logged at correct branch');

  const journal1 = await prisma.journalEntry.findFirst({
    where: { referenceType: 'RETURN', referenceId: return1.id },
    include: { lines: true },
  });
  assert(!!journal1, 'JournalEntry created for return 1, tagged RETURN');
  if (journal1) {
    const totalDebit = journal1.lines.filter((l) => l.direction === 'DEBIT').reduce((s, l) => s + Number(l.amount), 0);
    const totalCredit = journal1.lines.filter((l) => l.direction === 'CREDIT').reduce((s, l) => s + Number(l.amount), 0);
    assert(totalDebit === 200 && totalCredit === 200, `Journal entry balanced at 200 (Dr ${totalDebit} / Cr ${totalCredit})`);
  }

  // ============================================================
  console.log('\n--- Test 2: partial return on Order B (CREDIT), qty 2 of 4 - verify customer ledger ---');
  const return2Res = await api(token, 'POST', '/returns', {
    orderId: orderB.id,
    reason: 'Defective item',
    items: [{ productId: product.id, quantity: 2 }],
  });
  assert(return2Res.status === 201 || return2Res.status === 200, `Return on credit order created - status ${return2Res.status}`);
  const return2 = return2Res.json;

  await api(token, 'POST', `/returns/${return2.id}/approve`);
  const complete2Res = await api(token, 'POST', `/returns/${return2.id}/complete`);
  assert(complete2Res.status === 201 || complete2Res.status === 200, `Return on credit order completed - status ${complete2Res.status}: ${JSON.stringify(complete2Res.json)}`);

  const stockAfterReturn2 = await getStock(branch.id, product.id);
  assert(
    stockAfterReturn2 === stockAfterReturn1 + 2,
    `Stock restocked after return 2 (expected ${stockAfterReturn1 + 2}, got ${stockAfterReturn2})`,
  );

  const movement2 = await prisma.inventoryMovement.findFirst({
    where: { referenceId: return2.id, movementType: 'RETURN' },
  });
  assert(!!movement2, 'InventoryMovement logged with type RETURN for return 2 (credit order)');

  const customerLedgerAfterRefund = await prisma.customerLedgerEntry.findFirst({
    where: { customerId: customer.id },
    orderBy: { createdAt: 'desc' },
  });
  assert(
    customerLedgerAfterRefund?.direction === 'CREDIT',
    `CustomerLedgerEntry for refund has direction CREDIT (got ${customerLedgerAfterRefund?.direction})`,
  );
  assert(
    Number(customerLedgerAfterRefund?.amount) === 200,
    `CustomerLedgerEntry refund amount is 200 (got ${customerLedgerAfterRefund?.amount})`,
  );
  const balanceAfterRefund = Number(customerLedgerAfterRefund?.runningBalance);
  assert(
    balanceAfterRefund === 200,
    `Customer balance reduced from 400 to 200 after refund (got ${balanceAfterRefund})`,
  );

  // ============================================================
  console.log('\n--- Test 3: reject return quantity greater than remaining returnable ---');
  // Order A: purchased 5, already returned 2, remaining = 3. Try to return 10.
  const overReturnRes = await api(token, 'POST', '/returns', {
    orderId: orderA.id,
    reason: 'Testing over-quantity rejection',
    items: [{ productId: product.id, quantity: 10 }],
  });
  assert(
    overReturnRes.status === 400,
    `Over-quantity return rejected with 400 (got ${overReturnRes.status}: ${JSON.stringify(overReturnRes.json)})`,
  );

  // ============================================================
  console.log('\n--- Test 4: return exactly the remaining quantity, then confirm double-return is blocked ---');
  // Remaining on Order A is exactly 3 (5 purchased - 2 already returned)
  const return3Res = await api(token, 'POST', '/returns', {
    orderId: orderA.id,
    reason: 'Returning the rest',
    items: [{ productId: product.id, quantity: 3 }],
  });
  assert(
    return3Res.status === 201 || return3Res.status === 200,
    `Return of exact remaining quantity (3) accepted - status ${return3Res.status}`,
  );
  const return3 = return3Res.json;
  await api(token, 'POST', `/returns/${return3.id}/approve`);
  const complete3Res = await api(token, 'POST', `/returns/${return3.id}/complete`);
  assert(complete3Res.status === 201 || complete3Res.status === 200, `Return 3 completed - status ${complete3Res.status}`);

  const stockAfterReturn3 = await getStock(branch.id, product.id);
  assert(
    stockAfterReturn3 === stockAfterReturn2 + 3,
    `Stock restocked after return 3 (expected ${stockAfterReturn2 + 3}, got ${stockAfterReturn3})`,
  );

  // Now Order A is fully returned (2 + 3 = 5). Any further return attempt must be rejected.
  const duplicateReturnRes = await api(token, 'POST', '/returns', {
    orderId: orderA.id,
    reason: 'Trying to return again after fully returned',
    items: [{ productId: product.id, quantity: 1 }],
  });
  assert(
    duplicateReturnRes.status === 400,
    `Duplicate/over-return on fully-returned order rejected with 400 (got ${duplicateReturnRes.status}: ${JSON.stringify(duplicateReturnRes.json)})`,
  );

  // ============================================================
  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
