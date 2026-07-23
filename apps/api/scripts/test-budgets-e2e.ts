// End-to-end test for Budgets. Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-budgets-e2e.ts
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

async function main() {
  console.log('=== Budgets end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE' },
    include: { branches: { include: { tills: true } } },
  });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const branch = tenant.branches.find((b) => b.tills.length > 0) ?? tenant.branches[0];
  let till = branch.tills[0];
  if (!till) till = await prisma.till.create({ data: { tenantId: tenant.id, branchId: branch.id, label: 'Test Till' } });
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');

  const token = jwt.sign(
    { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );

  await api(token, 'POST', '/accounting/chart-of-accounts/seed');
  const salesAccount = await prisma.chartOfAccount.findFirst({ where: { tenantId: tenant.id, code: '4000' } });

  const suffix = Date.now();
  const periodName = `Budget Test Period ${suffix}`;

  console.log('--- Test 1: create budget ---');
  const budgetRes = await api(token, 'POST', '/budgets', {
    accountId: salesAccount!.id,
    periodName,
    amount: 1000,
  });
  assert(budgetRes.status === 201, `Budget created - status ${budgetRes.status}`);
  const budget = budgetRes.json;

  const dbBudget = await prisma.budget.findUnique({ where: { id: budget.id } });
  assert(Number(dbBudget?.amount) === 1000, `DB budget amount is 1000 (got ${dbBudget?.amount})`);

  const zeroAmountRes = await api(token, 'POST', '/budgets', {
    accountId: salesAccount!.id,
    periodName: `${periodName}-zero`,
    amount: 0,
  });
  assert(zeroAmountRes.status === 400, `Zero-amount budget rejected - status ${zeroAmountRes.status}`);

  console.log('\n--- Test 2: variance calculation against real sales journal entries ---');
  const fromDate = new Date();
  fromDate.setHours(0, 0, 0, 0);
  const toDate = new Date();
  toDate.setDate(toDate.getDate() + 1);

  // Measure the baseline actual first, since other test scripts today may have already
  // posted their own sales to this same Sales Revenue account - assert on the DELTA this
  // order causes, not an absolute value.
  const varianceBeforeRes = await api(
    token,
    'GET',
    `/budgets/variance?accountId=${salesAccount!.id}&periodName=${encodeURIComponent(periodName)}&fromDate=${fromDate.toISOString()}&toDate=${toDate.toISOString()}`,
  );
  const actualBefore = varianceBeforeRes.json.actual;

  const product = await prisma.product.create({
    data: { tenantId: tenant.id, name: `Budget Test Product ${suffix}`, sku: `BUDGET-${suffix}`, unitPrice: 300 },
  });
  await prisma.branchInventory.create({
    data: { tenantId: tenant.id, branchId: branch.id, productId: product.id, quantity: 10 },
  });

  const orderRes = await api(token, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 2, unitPrice: 300 }], // 600 in Sales Revenue (credit)
  });
  assert(orderRes.status === 201, `Order (posts 600 credit to Sales Revenue) created - status ${orderRes.status}`);

  const varianceRes = await api(
    token,
    'GET',
    `/budgets/variance?accountId=${salesAccount!.id}&periodName=${encodeURIComponent(periodName)}&fromDate=${fromDate.toISOString()}&toDate=${toDate.toISOString()}`,
  );
  assert(varianceRes.status === 200, `Variance endpoint returns 200 (got ${varianceRes.status})`);
  assert(varianceRes.json.budgeted === 1000, `Variance response budgeted is 1000 (got ${varianceRes.json.budgeted})`);
  const actualDelta = varianceRes.json.actual - actualBefore;
  // Sales Revenue is a REVENUE account, credited $600 by this order -> delta (debit - credit) = -600
  assert(actualDelta === -600, `This order's order added exactly -600 to actual (net debit-credit) (got delta ${actualDelta})`);
  assert(
    varianceRes.json.variance === varianceRes.json.actual - varianceRes.json.budgeted,
    'variance field equals actual - budgeted',
  );

  const missingBudgetRes = await api(
    token,
    'GET',
    `/budgets/variance?accountId=${salesAccount!.id}&periodName=NoSuchPeriod&fromDate=${fromDate.toISOString()}&toDate=${toDate.toISOString()}`,
  );
  assert(missingBudgetRes.status === 404, `Variance for nonexistent budget/periodName rejected - status ${missingBudgetRes.status}`);

  console.log('\n--- Test 3: list, filter, delete ---');
  const listRes = await api(token, 'GET', `/budgets?periodName=${encodeURIComponent(periodName)}`);
  assert(listRes.status === 200 && listRes.json.length === 1, `Filtered list returns exactly 1 budget (got ${listRes.json?.length})`);

  const deleteRes = await api(token, 'DELETE', `/budgets/${budget.id}`);
  assert(deleteRes.status === 200, `Delete succeeds - status ${deleteRes.status}`);

  const dbAfterDelete = await prisma.budget.findUnique({ where: { id: budget.id } });
  assert(dbAfterDelete === null, 'Deleted budget no longer exists in DB');

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
