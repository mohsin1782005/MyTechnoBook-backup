// End-to-end test for Opening Balances. Requires the dev server running
// (npm run start:dev) on localhost:3000. Mints its own JWT for an existing
// ACTIVE/full-access tenant's ADMIN user, creates fresh fixtures (customer,
// supplier) each run, then drives the real API while asserting on live DB
// state (JournalEntry/JournalEntryLine balance, CustomerLedgerEntry/
// SupplierLedgerEntry). Run with: npx ts-node scripts/test-opening-balances-e2e.ts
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
  const manager = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'MANAGER', isActive: true } });
  if (!admin) throw new Error('Tenant is missing an admin fixture.');

  console.log(`Using tenant: ${tenant.name} (${tenant.id})\n`);

  const adminToken = mint(admin.id, admin.email, 'ADMIN', tenant.id);
  const managerToken = manager ? mint(manager.id, manager.email, 'MANAGER', tenant.id) : null;

  await api(adminToken, 'POST', '/accounting/chart-of-accounts/seed');

  // --- 1. Role gating ---
  console.log('1. Role gating - ADMIN only');
  if (managerToken) {
    const managerAttempt = await api(managerToken, 'POST', '/opening-balances', { lines: [{ accountCode: '1000', amount: 1 }] });
    assert(managerAttempt.status === 403, `MANAGER blocked from POST /opening-balances, got ${managerAttempt.status}`);
  } else {
    console.log('  SKIP: no MANAGER fixture on this tenant to test against');
  }
  console.log();

  // --- 2. Validation ---
  console.log('2. Validation');
  const emptyAttempt = await api(adminToken, 'POST', '/opening-balances', {});
  assert(emptyAttempt.status === 400, `empty submission rejected, got ${emptyAttempt.status}`);

  const arDirectAttempt = await api(adminToken, 'POST', '/opening-balances', {
    lines: [{ accountCode: '1020', amount: 100 }],
  });
  assert(arDirectAttempt.status === 400, `direct Accounts Receivable line rejected (must use customerBalances), got ${arDirectAttempt.status}`);

  const apDirectAttempt = await api(adminToken, 'POST', '/opening-balances', {
    lines: [{ accountCode: '2000', amount: 100 }],
  });
  assert(apDirectAttempt.status === 400, `direct Accounts Payable line rejected (must use supplierBalances), got ${apDirectAttempt.status}`);
  console.log();

  // --- 3. Fresh fixtures ---
  console.log('3. Create fresh customer + supplier fixtures');
  const customer = await api(adminToken, 'POST', '/customers', { name: `OB Test Customer ${Date.now()}` });
  assert(customer.status === 201, `customer created, got ${customer.status}`);
  const supplier = await api(adminToken, 'POST', '/suppliers', { name: `OB Test Supplier ${Date.now()}` });
  assert(supplier.status === 201, `supplier created, got ${supplier.status}`);
  console.log();

  // --- 4. Post a real opening-balance entry ---
  console.log('4. Post opening balances (Cash 500, Inventory 1000, Customer owes 200, Supplier owed 300)');
  const post1 = await api(adminToken, 'POST', '/opening-balances', {
    asOfDate: '2026-01-01',
    lines: [
      { accountCode: '1000', amount: 500 },
      { accountCode: '1030', amount: 1000 },
    ],
    customerBalances: [{ customerId: customer.data.id, amount: 200 }],
    supplierBalances: [{ supplierId: supplier.data.id, amount: 300 }],
  });
  assert(post1.status === 201, `opening balances posted, got ${post1.status}: ${JSON.stringify(post1.data)}`);

  const je = await prisma.journalEntry.findFirst({
    where: { tenantId: tenant.id, id: post1.data.id },
    include: { lines: { include: { account: true } } },
  });
  assert(!!je, 'journal entry exists');
  assert(je?.referenceType === 'OPENING_BALANCE', 'referenceType is OPENING_BALANCE');

  const cashLine = je!.lines.find((l) => l.account.code === '1000');
  const invLine = je!.lines.find((l) => l.account.code === '1030');
  const arLine = je!.lines.find((l) => l.account.code === '1020');
  const apLine = je!.lines.find((l) => l.account.code === '2000');
  const equityLine = je!.lines.find((l) => l.account.code === '3100');

  assert(cashLine?.direction === 'DEBIT', 'Cash line is a DEBIT (normal for an ASSET)');
  approx(cashLine?.amount, 500, 'Cash line = 500');
  assert(invLine?.direction === 'DEBIT', 'Inventory line is a DEBIT');
  approx(invLine?.amount, 1000, 'Inventory line = 1000');
  assert(arLine?.direction === 'DEBIT', 'AR line is a DEBIT (customer owes the business)');
  approx(arLine?.amount, 200, 'AR line = 200 (sum of customerBalances)');
  assert(apLine?.direction === 'CREDIT', 'AP line is a CREDIT (business owes the supplier)');
  approx(apLine?.amount, 300, 'AP line = 300 (sum of supplierBalances)');
  assert(!!equityLine, 'Opening Balance Equity plug line exists');
  assert(equityLine?.direction === 'CREDIT', 'plug is a CREDIT (debits exceeded credits before the plug)');
  approx(equityLine?.amount, 1400, 'plug amount = 1400 (1700 debits - 300 credits)');

  const totalDebits = je!.lines.filter((l) => l.direction === 'DEBIT').reduce((s, l) => s + Number(l.amount), 0);
  const totalCredits = je!.lines.filter((l) => l.direction === 'CREDIT').reduce((s, l) => s + Number(l.amount), 0);
  approx(totalDebits, totalCredits, 'journal entry balanced (debits === credits)');
  approx(totalDebits, 1700, 'total debits = 1700');
  console.log();

  // --- 5. Ledger entries ---
  console.log('5. Customer/supplier ledger entries');
  const customerLedger = await prisma.customerLedgerEntry.findFirst({
    where: { tenantId: tenant.id, customerId: customer.data.id },
  });
  assert(!!customerLedger, 'customer ledger entry exists');
  assert(customerLedger?.direction === 'DEBIT', 'customer ledger entry is a DEBIT');
  approx(customerLedger?.amount, 200, 'customer ledger amount = 200');
  approx(customerLedger?.runningBalance, 200, 'customer running balance = 200');
  assert(!!customerLedger?.note?.includes('Opening balance'), 'customer ledger note mentions "Opening balance"');
  assert(!!customerLedger?.note?.includes('2026-01-01'), 'customer ledger note includes the asOfDate');

  const supplierLedger = await prisma.supplierLedgerEntry.findFirst({
    where: { tenantId: tenant.id, supplierId: supplier.data.id },
  });
  assert(!!supplierLedger, 'supplier ledger entry exists');
  assert(supplierLedger?.direction === 'DEBIT', 'supplier ledger entry is a DEBIT (increases what we owe them)');
  approx(supplierLedger?.amount, 300, 'supplier ledger amount = 300');
  approx(supplierLedger?.runningBalance, 300, 'supplier running balance = 300');

  const customerDetail = await api(adminToken, 'GET', `/customers/${customer.data.id}`);
  approx(customerDetail.data.currentBalance, 200, 'GET /customers/:id currentBalance reflects the opening balance');
  const supplierDetail = await api(adminToken, 'GET', `/suppliers/${supplier.data.id}`);
  approx(supplierDetail.data.currentBalance, 300, 'GET /suppliers/:id currentBalance reflects the opening balance');
  console.log();

  // --- 6. Re-running later for one more customer posts an independent entry ---
  console.log('6. A second, later submission posts its own independent balanced entry');
  const customer2 = await api(adminToken, 'POST', '/customers', { name: `OB Test Customer 2 ${Date.now()}` });
  const post2 = await api(adminToken, 'POST', '/opening-balances', {
    customerBalances: [{ customerId: customer2.data.id, amount: 50 }],
  });
  assert(post2.status === 201, `second submission posted, got ${post2.status}`);
  assert(post2.data.id !== post1.data.id, 'second submission is a distinct journal entry, not merged with the first');
  const je2 = await prisma.journalEntry.findFirst({
    where: { id: post2.data.id },
    include: { lines: { include: { account: true } } },
  });
  const debits2 = je2!.lines.filter((l) => l.direction === 'DEBIT').reduce((s, l) => s + Number(l.amount), 0);
  const credits2 = je2!.lines.filter((l) => l.direction === 'CREDIT').reduce((s, l) => s + Number(l.amount), 0);
  approx(debits2, credits2, 'second entry is independently balanced');
  approx(debits2, 50, 'second entry totals 50 (just the one new customer)');
  console.log();

  // --- 7. History ---
  console.log('7. GET /opening-balances history');
  const history = await api(adminToken, 'GET', '/opening-balances');
  assert(history.status === 200, `history loaded, got ${history.status}`);
  assert(
    history.data.some((e: { id: string }) => e.id === post1.data.id) &&
      history.data.some((e: { id: string }) => e.id === post2.data.id),
    'history includes both submissions from this run',
  );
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
