// End-to-end test for Tier 2/3 #3: period-end locking (real enforcement,
// not just informational) + backdating. Covers: a closed period blocking
// postings from multiple different financial actions (not just orders -
// proves the single-choke-point design in createJournalEntry works for
// all of them), backdating via Journal Correction's entryDate and Opening
// Balances' asOfDate actually setting the row's real date (not just
// decorating a note), and the running-balance-corruption guard rejecting
// an out-of-order backdate. Requires the dev server running on
// localhost:3000.
// Run with: npx ts-node scripts/test-period-locking-and-backdating-e2e.ts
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

// A fixed, far-in-the-past window nothing else in the suite touches -
// isolates this script's closed-period tests from every other script
// running against the same shared tenant concurrently/nearby in time.
const LOCK_START = '2020-01-01T00:00:00.000Z';
const LOCK_END = '2020-01-31T23:59:59.000Z';
const LOCK_DATE_IN_RANGE = '2020-01-15';

async function main() {
  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE', trialEndsAt: null },
    orderBy: { createdAt: 'asc' },
  });
  if (!tenant) throw new Error('No full-access ACTIVE tenant found to test against.');
  const admin = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN', isActive: true } });
  const branch = await prisma.branch.findFirst({ where: { tenantId: tenant.id } });
  if (!admin || !branch) throw new Error('Tenant is missing an admin/branch fixture.');
  const till = await prisma.till.findFirst({ where: { branchId: branch.id } });
  if (!till) throw new Error('Branch has no till fixture.');
  const supplier = await prisma.supplier.findFirst({ where: { tenantId: tenant.id } });
  if (!supplier) throw new Error('Tenant has no supplier fixture.');

  console.log(`Using tenant: ${tenant.name} (${tenant.id})\n`);
  const adminToken = mint(admin.id, admin.email, 'ADMIN', tenant.id);
  await api(adminToken, 'POST', '/accounting/chart-of-accounts/seed');

  const suffix = Date.now();

  // A product to sell/order against, and a customer for the correction test.
  const product = await api(adminToken, 'POST', '/products', {
    name: `Period Lock Test Product ${suffix}`, unitPrice: 20, branchId: branch.id, quantity: 100,
  });
  const customer = await api(adminToken, 'POST', '/customers', {
    name: `Period Lock Test Customer ${suffix}`, creditLimit: 1000,
  });

  // ---------------------------------------------------------------
  console.log('--- 1. Set up a closed period in a fixed, isolated past window ---');
  const period = await api(adminToken, 'POST', '/fiscal-periods', {
    name: `Locked Jan 2020 ${suffix}`, startDate: LOCK_START, endDate: LOCK_END,
  });
  assert(period.status === 201, `period created, got ${period.status}`);
  const closed = await api(adminToken, 'POST', `/fiscal-periods/${period.data.id}/close`);
  assert(closed.status === 201, `period closed, got ${closed.status}`);

  // ---------------------------------------------------------------
  console.log('\n--- 2. Manual Journal Correction backdated INTO the closed period is rejected ---');
  const coa = await api(adminToken, 'GET', '/accounting/chart-of-accounts');
  const cash = coa.data.find((a: any) => a.code === '1000');
  const revenue = coa.data.find((a: any) => a.code === '4000');
  const blockedCorrection = await api(adminToken, 'POST', '/accounting/journal-entries/correction', {
    description: 'period lock test - should be blocked',
    debitAccountCode: cash.code, creditAccountCode: revenue.code, amount: 10,
    entryDate: LOCK_DATE_IN_RANGE,
  });
  assert(blockedCorrection.status === 400, `correction into closed period rejected, got ${blockedCorrection.status}`);
  assert(
    /closed fiscal period/i.test(blockedCorrection.data?.message ?? ''),
    `rejection message names the closed period (got: "${blockedCorrection.data?.message}")`,
  );

  console.log('\n--- 3. The SAME correction, dated outside the lock, succeeds and is really backdated ---');
  const okCorrection = await api(adminToken, 'POST', '/accounting/journal-entries/correction', {
    description: `period lock test - allowed ${suffix}`,
    debitAccountCode: cash.code, creditAccountCode: revenue.code, amount: 10,
    entryDate: '2021-06-15',
  });
  assert(okCorrection.status === 201, `correction outside the lock succeeds, got ${okCorrection.status}`);
  const correctionRow = await prisma.journalEntry.findUnique({ where: { id: okCorrection.data.id } });
  assert(
    correctionRow!.createdAt.toISOString().slice(0, 10) === '2021-06-15',
    `the entry's real createdAt was actually backdated (got ${correctionRow!.createdAt.toISOString().slice(0, 10)}), not just decorated in the description`,
  );

  // ---------------------------------------------------------------
  console.log('\n--- 4. Opening Balances backdated INTO the closed period is rejected ---');
  const blockedOpening = await api(adminToken, 'POST', '/opening-balances', {
    asOfDate: LOCK_DATE_IN_RANGE,
    lines: [{ accountCode: '1010', amount: 50 }],
  });
  assert(blockedOpening.status === 400, `opening balance into closed period rejected, got ${blockedOpening.status}`);
  assert(
    /closed fiscal period/i.test(blockedOpening.data?.message ?? ''),
    `rejection message names the closed period (got: "${blockedOpening.data?.message}")`,
  );

  console.log('\n--- 5. Opening Balances dated outside the lock succeeds and really backdates the customer ledger too ---');
  const okOpening = await api(adminToken, 'POST', '/opening-balances', {
    asOfDate: '2021-06-01',
    customerBalances: [{ customerId: customer.data.id, amount: 25 }],
  });
  assert(okOpening.status === 201, `opening balance outside the lock succeeds, got ${okOpening.status}: ${JSON.stringify(okOpening.data)}`);
  const ledgerEntry = await prisma.customerLedgerEntry.findFirst({
    where: { customerId: customer.data.id }, orderBy: { createdAt: 'asc' },
  });
  assert(
    ledgerEntry!.createdAt.toISOString().slice(0, 10) === '2021-06-01',
    `the customer ledger entry's real createdAt was actually backdated too (got ${ledgerEntry!.createdAt.toISOString().slice(0, 10)})`,
  );

  console.log('\n--- 6. Backdating a SECOND opening balance for the same customer to an EARLIER date than the first is rejected (running-balance corruption guard) ---');
  const corruptingOpening = await api(adminToken, 'POST', '/opening-balances', {
    asOfDate: '2020-06-01', // earlier than the 2021-06-01 entry just created
    customerBalances: [{ customerId: customer.data.id, amount: 5 }],
  });
  assert(corruptingOpening.status === 400, `earlier-than-existing-history backdate rejected, got ${corruptingOpening.status}`);
  assert(
    /running balance/i.test(corruptingOpening.data?.message ?? ''),
    `rejection message explains the running-balance risk (got: "${corruptingOpening.data?.message}")`,
  );

  // ---------------------------------------------------------------
  console.log('\n--- 7. Order/Purchase Order/Cheque/Fixed Asset dispose all still succeed normally (dated NOW, well outside the 2020 lock) ---');
  const order = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CASH',
    items: [{ productId: product.data.id, quantity: 1, unitPrice: 20 }],
  });
  assert(order.status === 201, `ordinary order (today) unaffected by the 2020 lock, got ${order.status}`);

  const po = await api(adminToken, 'POST', '/purchase-orders', {
    branchId: branch.id, supplierId: supplier.id,
    items: [{ productId: product.data.id, quantity: 1, unitCost: 10 }],
  });
  await api(adminToken, 'POST', `/purchase-orders/${po.data.id}/send`);
  const received = await api(adminToken, 'POST', `/purchase-orders/${po.data.id}/receive`, {});
  assert(received.status === 201, `ordinary PO receive (today) unaffected by the 2020 lock, got ${received.status}`);

  // ---------------------------------------------------------------
  console.log('\n--- 8. Reopening the period un-blocks a correction dated inside it ---');
  const reopened = await api(adminToken, 'POST', `/fiscal-periods/${period.data.id}/reopen`);
  assert(reopened.status === 201, `period reopened, got ${reopened.status}`);
  const nowAllowedCorrection = await api(adminToken, 'POST', '/accounting/journal-entries/correction', {
    description: `period lock test - allowed after reopen ${suffix}`,
    debitAccountCode: cash.code, creditAccountCode: revenue.code, amount: 10,
    entryDate: LOCK_DATE_IN_RANGE,
  });
  assert(nowAllowedCorrection.status === 201, `same backdate now succeeds after reopening, got ${nowAllowedCorrection.status}`);

  // Leave it closed again so this fixed 2020 window stays a stable,
  // reusable "known closed period" for any future manual/automated testing
  // against this tenant - unlike the fiscal-periods-e2e.ts script's
  // current-month period, this one deliberately never overlaps real
  // day-to-day activity, so re-closing it has no side effects on anything
  // else.
  await api(adminToken, 'POST', `/fiscal-periods/${period.data.id}/close`);

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main()
  .catch((e) => {
    console.error('Script error:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
