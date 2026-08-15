// End-to-end test for tax handling (Tier 1). Requires the dev server running
// (npm run start:dev) on localhost:3000. Mints its own JWT (bypassing Supabase
// login) for an existing ACTIVE/full-access tenant's ADMIN user, creates fresh
// fixtures (tax rate, taxed + untaxed products, orders, a partial return, a
// void) each run, then drives the real API while asserting on live DB state
// (OrderItem/Return/ReturnItem tax fields, JournalEntryLine splits, the tax
// report). Run with: npx ts-node scripts/test-tax-e2e.ts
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

function approx(actual: unknown, expected: number, message: string, tol = 0.01) {
  assert(Math.abs(Number(actual) - expected) < tol, `${message} (got ${actual}, expected ${expected})`);
}

function mint(userId: string, email: string, role: string, tenantId: string | null) {
  return jwt.sign({ sub: userId, email, role, tenantId }, process.env.JWT_SECRET as string, {
    expiresIn: '1h',
  });
}

async function api(token: string | null, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function main() {
  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE', trialEndsAt: null },
    orderBy: { createdAt: 'asc' },
  });
  if (!tenant) throw new Error('No full-access ACTIVE tenant found to test against.');
  const admin = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN', isActive: true } });
  const cashier = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'CASHIER', isActive: true } });
  const branch = await prisma.branch.findFirst({ where: { tenantId: tenant.id } });
  if (!admin || !cashier || !branch) throw new Error('Tenant is missing an admin/cashier/branch fixture.');
  const till = await prisma.till.findFirst({ where: { branchId: branch.id } });
  if (!till) throw new Error('Branch has no till fixture.');

  console.log(`Using tenant: ${tenant.name} (${tenant.id})\n`);

  // netTaxPayable is deliberately a whole-Tax-Payable-account aggregate (by
  // design - real tax liability doesn't partition by which rate object
  // posted it), so it is NOT isolated to this run the way byRate's
  // per-taxRateId query naturally is. Anchoring the report window to this
  // run's own start time (not a fixed lookback) keeps repeated runs within
  // the same hour from contaminating each other's netTaxPayable figure.
  const testStartedAt = new Date();

  const adminToken = mint(admin.id, admin.email, 'ADMIN', tenant.id);
  const cashierToken = mint(cashier.id, cashier.email, 'CASHIER', tenant.id);

  // --- 0. Backfill Chart of Accounts with 2010 Tax Payable (idempotent -
  // tenants approved before this feature existed won't have it yet) ---
  await api(adminToken, 'POST', '/accounting/chart-of-accounts/seed');

  // --- 1. Tax rate CRUD + role gating ---
  console.log('1. Tax rate CRUD + role gating');
  const rateName = `Test VAT ${Date.now()}`;
  const createRate = await api(adminToken, 'POST', '/tax-rates', { name: rateName, rate: 15 });
  assert(createRate.status === 201, `POST /tax-rates -> 201, got ${createRate.status}`);
  const rateId = createRate.data.id;
  approx(createRate.data.rate, 15, 'rate stored as 15');
  assert(createRate.data.isActive === true, 'new rate defaults active');

  const cashierCreate = await api(cashierToken, 'POST', '/tax-rates', { name: 'x', rate: 1 });
  assert(cashierCreate.status === 403, `CASHIER blocked from POST /tax-rates, got ${cashierCreate.status}`);
  const cashierRead = await api(cashierToken, 'GET', '/tax-rates');
  assert(cashierRead.status === 200, `CASHIER allowed GET /tax-rates, got ${cashierRead.status}`);
  console.log();

  // --- 2. Product tax-rate assignment ---
  console.log('2. Product tax-rate assignment');
  const taxedProduct = await api(adminToken, 'POST', '/products', {
    name: `Taxed Widget ${Date.now()}`,
    unitPrice: 100,
    taxRateId: rateId,
    branchId: branch.id,
    quantity: 100,
  });
  assert(taxedProduct.status === 201, `taxed product created, got ${taxedProduct.status}`);
  assert(taxedProduct.data.taxRateId === rateId, 'taxed product has taxRateId set');

  const untaxedProduct = await api(adminToken, 'POST', '/products', {
    name: `Untaxed Widget ${Date.now()}`,
    unitPrice: 50,
    branchId: branch.id,
    quantity: 100,
  });
  assert(untaxedProduct.status === 201, `untaxed product created, got ${untaxedProduct.status}`);
  assert(untaxedProduct.data.taxRateId == null, 'untaxed product has no taxRateId');

  const productById = await api(adminToken, 'GET', `/products/${taxedProduct.data.id}`);
  assert(productById.data.taxRate?.id === rateId, 'GET /products/:id includes the taxRate relation');
  console.log();

  // --- 3. Order mixing taxed + untaxed items ---
  console.log('3. Order (taxed qty=3 @ $100, untaxed qty=2 @ $50)');
  const order1 = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [
      { productId: taxedProduct.data.id, quantity: 3, unitPrice: 100 },
      { productId: untaxedProduct.data.id, quantity: 2, unitPrice: 50 },
    ],
  });
  assert(order1.status === 201, `order created, got ${order1.status}`);
  approx(order1.data.subtotal, 400, 'order1.subtotal');
  approx(order1.data.taxAmount, 45, 'order1.taxAmount (15% of the $300 taxed portion only)');
  approx(order1.data.totalAmount, 445, 'order1.totalAmount');

  const order1Items = await prisma.orderItem.findMany({ where: { orderId: order1.data.id } });
  const taxedLine = order1Items.find((i) => i.productId === taxedProduct.data.id)!;
  const untaxedLine = order1Items.find((i) => i.productId === untaxedProduct.data.id)!;
  approx(taxedLine.taxAmount, 45, 'taxed OrderItem.taxAmount');
  assert(taxedLine.taxRateId === rateId, 'taxed OrderItem.taxRateId set correctly');
  approx(untaxedLine.taxAmount, 0, 'untaxed OrderItem.taxAmount is 0');
  assert(untaxedLine.taxRateId === null, 'untaxed OrderItem.taxRateId is null');

  const je1 = await prisma.journalEntry.findFirst({
    where: { tenantId: tenant.id, referenceType: 'ORDER', referenceId: order1.data.id },
    include: { lines: { include: { account: true } } },
  });
  assert(!!je1, 'journal entry exists for order1');
  const debit1 = je1!.lines.find((l) => l.direction === 'DEBIT' && l.account.code === '1000');
  const revCredit1 = je1!.lines.find((l) => l.direction === 'CREDIT' && l.account.code === '4000');
  const taxCredit1 = je1!.lines.find((l) => l.direction === 'CREDIT' && l.account.code === '2010');
  approx(debit1?.amount, 445, 'JE: Dr Cash(1000) = 445');
  approx(revCredit1?.amount, 400, 'JE: Cr Sales Revenue(4000) = 400 (subtotal only)');
  approx(taxCredit1?.amount, 45, 'JE: Cr Tax Payable(2010) = 45');
  const totalDebits1 = je1!.lines.filter((l) => l.direction === 'DEBIT').reduce((s, l) => s + Number(l.amount), 0);
  const totalCredits1 = je1!.lines.filter((l) => l.direction === 'CREDIT').reduce((s, l) => s + Number(l.amount), 0);
  approx(totalDebits1, totalCredits1, 'journal entry balanced (debits === credits)');
  console.log();

  // --- 4. Partial return: proportional tax reversal ---
  console.log('4. Partial return (1 of 3 taxed units)');
  const returnCreate = await api(adminToken, 'POST', '/returns', {
    orderId: order1.data.id,
    reason: 'self-test partial return',
    items: [{ productId: taxedProduct.data.id, quantity: 1 }],
  });
  assert(returnCreate.status === 201, `return created, got ${returnCreate.status}`);
  approx(returnCreate.data.subtotal, 100, 'return.subtotal (1 of 3 units)');
  approx(returnCreate.data.taxAmount, 15, 'return.taxAmount (prorated: 45/3 * 1)');
  approx(returnCreate.data.totalAmount, 115, 'return.totalAmount');

  const returnId = returnCreate.data.id;
  const approveRes = await api(adminToken, 'POST', `/returns/${returnId}/approve`);
  assert(approveRes.status === 200 || approveRes.status === 201, `return approved, got ${approveRes.status}`);
  const completeRes = await api(adminToken, 'POST', `/returns/${returnId}/complete`);
  assert(completeRes.status === 200 || completeRes.status === 201, `return completed, got ${completeRes.status}`);

  const je2 = await prisma.journalEntry.findFirst({
    where: { tenantId: tenant.id, referenceType: 'RETURN', referenceId: returnId },
    include: { lines: { include: { account: true } } },
  });
  assert(!!je2, 'journal entry exists for the return');
  const revDebit2 = je2!.lines.find((l) => l.direction === 'DEBIT' && l.account.code === '4000');
  const taxDebit2 = je2!.lines.find((l) => l.direction === 'DEBIT' && l.account.code === '2010');
  const credit2 = je2!.lines.find((l) => l.direction === 'CREDIT' && l.account.code === '1000');
  approx(revDebit2?.amount, 100, 'Return JE: Dr Sales Revenue(4000) = 100');
  approx(taxDebit2?.amount, 15, 'Return JE: Dr Tax Payable(2010) = 15 (prorated)');
  approx(credit2?.amount, 115, 'Return JE: Cr Cash(1000) = 115 (full refund inc. tax)');
  console.log();

  // --- 5. Void: generic line-flip correctly reverses Tax Payable too ---
  console.log('5. Void a taxed order');
  const order2 = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: taxedProduct.data.id, quantity: 1, unitPrice: 100 }],
  });
  assert(order2.status === 201, `order2 created, got ${order2.status}`);
  approx(order2.data.taxAmount, 15, 'order2.taxAmount');

  const voidRes = await api(adminToken, 'POST', `/orders/${order2.data.id}/void`, { reason: 'self-test void' });
  assert(voidRes.status === 200 || voidRes.status === 201, `order2 voided, got ${voidRes.status}`);

  const je3 = await prisma.journalEntry.findFirst({
    where: { tenantId: tenant.id, referenceType: 'ORDER_VOID', referenceId: order2.data.id },
    include: { lines: { include: { account: true } } },
  });
  assert(!!je3, 'void journal entry exists');
  const taxLineInVoid = je3!.lines.find((l) => l.account.code === '2010');
  assert(taxLineInVoid?.direction === 'DEBIT', 'void JE flips Tax Payable to a DEBIT (reverses the original credit)');
  approx(taxLineInVoid?.amount, 15, 'void JE Tax Payable line matches the original amount');
  console.log();

  // --- 6. Tax report: net payable (ledger-accurate) + by-rate breakdown ---
  console.log('6. Tax report');
  const from = testStartedAt.toISOString();
  const to = new Date(Date.now() + 60 * 1000).toISOString();
  const report = await api(adminToken, 'GET', `/accounting/tax-report?fromDate=${from}&toDate=${to}`);
  assert(report.status === 200, `tax report loaded, got ${report.status}`);
  const rateRow = report.data.byRate.find((r: { taxRateId: string }) => r.taxRateId === rateId);
  assert(!!rateRow, 'tax report byRate includes our test rate');
  if (rateRow) {
    // byRate filters on order.status === 'COMPLETED', so order2 (now VOIDED)
    // is correctly excluded here too - collected reflects only order1's $45.
    approx(rateRow.taxCollected, 45, 'byRate.taxCollected = 45 (order1 only - order2 excluded, it is now VOIDED)');
    approx(rateRow.taxReversedByReturns, 15, 'byRate.taxReversedByReturns = 15 (the partial return)');
    approx(rateRow.netTax, 30, 'byRate net = 30 (45 - 15)');
  }
  // netTaxPayable: ledger-accurate off real JournalEntryLine activity -
  // 45 (order1) - 15 (return) + 15 (order2) - 15 (order2's void) = 30.
  // Matches byRate exactly here because the sale, return, AND void all
  // happened inside the same queried window - see the comment on
  // getTaxReport for the one edge case where they can legitimately diverge
  // (re-querying a past period after a much-later void).
  approx(report.data.netTaxPayable, 30, 'netTaxPayable = 30 (agrees with byRate net within the same window)');
  console.log();

  // --- 7. A deactivated rate stops taxing new sales (product assignment untouched) ---
  console.log('7. Deactivated rate -> untaxed going forward');
  const deactivate = await api(adminToken, 'PATCH', `/tax-rates/${rateId}`, { isActive: false });
  assert(deactivate.status === 200, `rate deactivated, got ${deactivate.status}`);

  const order3 = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: taxedProduct.data.id, quantity: 1, unitPrice: 100 }],
  });
  assert(order3.status === 201, `order3 created, got ${order3.status}`);
  approx(order3.data.taxAmount, 0, 'order3.taxAmount = 0 (rate inactive at sale time)');
  approx(order3.data.totalAmount, 100, 'order3.totalAmount unaffected by tax');
  console.log();

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main()
  .catch((e) => {
    console.error('Script error:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
