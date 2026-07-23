// End-to-end test for Recurring Transactions. Requires the dev server running on
// localhost:3000, and the RECURRING_TRANSACTION JournalReferenceType migration applied +
// prisma generate re-run for the /run-due assertions to pass.
// Run with: npx ts-node scripts/test-recurring-transactions-e2e.ts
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
  console.log('=== Recurring Transactions end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' } });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');

  const token = jwt.sign(
    { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );

  await api(token, 'POST', '/accounting/chart-of-accounts/seed');
  const rentAccount = await prisma.chartOfAccount.findFirst({ where: { tenantId: tenant.id, code: '5010' } });

  console.log('--- Test 1: create due (past nextRunDate) and not-yet-due transactions ---');
  const dueRes = await api(token, 'POST', '/recurring-transactions', {
    accountId: rentAccount!.id,
    description: 'Monthly rent',
    amount: 400,
    frequency: 'MONTHLY',
    nextRunDate: daysFromNow(-1),
  });
  assert(dueRes.status === 201, `Due recurring transaction created - status ${dueRes.status}`);
  const dueTxn = dueRes.json;

  const notDueRes = await api(token, 'POST', '/recurring-transactions', {
    accountId: rentAccount!.id,
    description: 'Not due yet',
    amount: 100,
    frequency: 'WEEKLY',
    nextRunDate: daysFromNow(30),
  });
  assert(notDueRes.status === 201, `Not-yet-due recurring transaction created - status ${notDueRes.status}`);

  const zeroAmountRes = await api(token, 'POST', '/recurring-transactions', {
    accountId: rentAccount!.id,
    description: 'Bad',
    amount: 0,
    frequency: 'MONTHLY',
    nextRunDate: daysFromNow(-1),
  });
  assert(zeroAmountRes.status === 400, `Zero-amount recurring transaction rejected - status ${zeroAmountRes.status}`);

  console.log('\n--- Test 2: run-due processes only the due one, posts journal, advances nextRunDate by 1 month ---');
  const runDueRes = await api(token, 'POST', '/recurring-transactions/run-due');
  assert(runDueRes.status === 201, `run-due succeeds - status ${runDueRes.status}`);
  assert(
    runDueRes.json.processed?.some((p: any) => p.id === dueTxn.id),
    'run-due processed list includes the due transaction',
  );
  assert(
    !runDueRes.json.processed?.some((p: any) => p.id === notDueRes.json.id),
    'run-due processed list does NOT include the not-yet-due transaction',
  );

  const dbDueTxn = await prisma.recurringTransaction.findUnique({ where: { id: dueTxn.id } });
  const originalNextRunDate = new Date(dueTxn.nextRunDate);
  const expectedNextRunDate = new Date(originalNextRunDate);
  expectedNextRunDate.setMonth(expectedNextRunDate.getMonth() + 1);
  assert(
    dbDueTxn?.nextRunDate.getTime() === expectedNextRunDate.getTime(),
    `DB nextRunDate advanced by 1 month for MONTHLY frequency (expected ${expectedNextRunDate.toISOString()}, got ${dbDueTxn?.nextRunDate.toISOString()})`,
  );

  const journal = await prisma.journalEntry.findFirst({
    where: { referenceType: 'RECURRING_TRANSACTION', referenceId: dueTxn.id },
    include: { lines: true },
  });
  assert(!!journal, 'JournalEntry created for the due transaction, tagged RECURRING_TRANSACTION');
  if (journal) {
    const debitLine = journal.lines.find((l) => l.direction === 'DEBIT');
    const creditLine = journal.lines.find((l) => l.direction === 'CREDIT');
    assert(debitLine?.accountId === rentAccount!.id, 'Debit line is against the specified account (Rent Expense)');
    assert(Number(debitLine?.amount) === 400 && Number(creditLine?.amount) === 400, 'Journal balanced at 400');
  }

  const dbNotDueTxn = await prisma.recurringTransaction.findUnique({ where: { id: notDueRes.json.id } });
  assert(
    dbNotDueTxn?.nextRunDate.toISOString() === notDueRes.json.nextRunDate,
    'DB nextRunDate for the not-yet-due transaction is unchanged',
  );

  console.log('\n--- Test 3: running due again is a no-op (nextRunDate now in the future) ---');
  const runDueAgainRes = await api(token, 'POST', '/recurring-transactions/run-due');
  assert(runDueAgainRes.status === 201, `Second run-due call succeeds - status ${runDueAgainRes.status}`);
  assert(
    !runDueAgainRes.json.processed?.some((p: any) => p.id === dueTxn.id),
    'Second run-due call does not reprocess the already-advanced transaction',
  );

  console.log('\n--- Test 4: deactivate, then confirm it is excluded from run-due ---');
  const overdueRes = await api(token, 'POST', '/recurring-transactions', {
    accountId: rentAccount!.id,
    description: 'Overdue but will be deactivated',
    amount: 50,
    frequency: 'YEARLY',
    nextRunDate: daysFromNow(-5),
  });
  const overdueTxn = overdueRes.json;

  const deactivateRes = await api(token, 'POST', `/recurring-transactions/${overdueTxn.id}/deactivate`);
  assert(deactivateRes.status === 201, `Deactivate succeeds - status ${deactivateRes.status}`);

  const redeactivateRes = await api(token, 'POST', `/recurring-transactions/${overdueTxn.id}/deactivate`);
  assert(redeactivateRes.status === 400, `Re-deactivating an already-inactive transaction rejected - status ${redeactivateRes.status}`);

  const runDueAfterDeactivateRes = await api(token, 'POST', '/recurring-transactions/run-due');
  assert(
    !runDueAfterDeactivateRes.json.processed?.some((p: any) => p.id === overdueTxn.id),
    'Deactivated (but overdue) transaction is excluded from run-due',
  );

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
