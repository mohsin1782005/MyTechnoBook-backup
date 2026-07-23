// End-to-end test for Bank Reconciliation. Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-bank-reconciliation-e2e.ts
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
  console.log('=== Bank Reconciliation end-to-end test ===\n');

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
  const bankAccount = await prisma.chartOfAccount.findFirst({ where: { tenantId: tenant.id, code: '1010' } });
  const cashAccount = await prisma.chartOfAccount.findFirst({ where: { tenantId: tenant.id, code: '1000' } });

  const suffix = Date.now();
  const product = await prisma.product.create({
    data: { tenantId: tenant.id, name: `BankRecon Test Product ${suffix}`, sku: `BR-${suffix}`, unitPrice: 200 },
  });
  await prisma.branchInventory.create({
    data: { tenantId: tenant.id, branchId: branch.id, productId: product.id, quantity: 10 },
  });

  console.log('--- Test 1: create statement entry, match to a real journal entry on the same account ---');
  const orderRes = await api(token, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'BANK',
    items: [{ productId: product.id, quantity: 1, unitPrice: 200 }],
  });
  assert(orderRes.status === 201, `BANK order created (posts a journal entry against Bank 1010) - status ${orderRes.status}`);

  const orderJournal = await prisma.journalEntry.findFirst({
    where: { referenceType: 'ORDER', referenceId: orderRes.json.id },
  });

  const entryRes = await api(token, 'POST', '/bank-statement-entries', {
    accountId: bankAccount!.id,
    date: new Date().toISOString(),
    description: 'POS deposit',
    amount: 200,
  });
  assert(entryRes.status === 201, `Bank statement entry created - status ${entryRes.status}`);
  const entry = entryRes.json;

  const dbEntry = await prisma.bankStatementEntry.findUnique({ where: { id: entry.id } });
  assert(dbEntry?.isReconciled === false, `DB isReconciled false by default (got ${dbEntry?.isReconciled})`);

  const wrongAccountMatchRes = await api(token, 'POST', `/bank-statement-entries/${entry.id}/match`, {
    journalEntryId: orderJournal!.id,
  });
  // orderJournal DOES have a Bank(1010) line since paymentMethod was BANK, so this should actually succeed.
  assert(wrongAccountMatchRes.status === 201, `Match to the correct-account journal entry succeeds - status ${wrongAccountMatchRes.status}`);

  const dbEntryMatched = await prisma.bankStatementEntry.findUnique({ where: { id: entry.id } });
  assert(dbEntryMatched?.isReconciled === true, `DB isReconciled true after match (got ${dbEntryMatched?.isReconciled})`);
  assert(dbEntryMatched?.matchedEntryId === orderJournal!.id, 'DB matchedEntryId points to the correct journal entry');

  console.log('\n--- Test 2: reject matching to a journal entry with no line on that account ---');
  const cashOrderRes = await api(token, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 200 }],
  });
  const cashOrderJournal = await prisma.journalEntry.findFirst({
    where: { referenceType: 'ORDER', referenceId: cashOrderRes.json.id },
  });

  const entry2Res = await api(token, 'POST', '/bank-statement-entries', {
    accountId: bankAccount!.id,
    date: new Date().toISOString(),
    description: 'Unrelated deposit',
    amount: 200,
  });
  const entry2 = entry2Res.json;

  const mismatchRes = await api(token, 'POST', `/bank-statement-entries/${entry2.id}/match`, {
    journalEntryId: cashOrderJournal!.id,
  });
  assert(
    mismatchRes.status === 400,
    `Matching to a CASH-only journal entry (no Bank line) rejected - status ${mismatchRes.status}`,
  );

  console.log('\n--- Test 3: re-match rejection, unmatch, then re-unmatch rejection ---');
  const rematchRes = await api(token, 'POST', `/bank-statement-entries/${entry.id}/match`, {
    journalEntryId: orderJournal!.id,
  });
  assert(rematchRes.status === 400, `Re-matching an already-reconciled entry rejected - status ${rematchRes.status}`);

  const unmatchRes = await api(token, 'POST', `/bank-statement-entries/${entry.id}/unmatch`);
  assert(unmatchRes.status === 201, `Unmatch succeeds - status ${unmatchRes.status}`);

  const dbEntryUnmatched = await prisma.bankStatementEntry.findUnique({ where: { id: entry.id } });
  assert(dbEntryUnmatched?.isReconciled === false, `DB isReconciled false after unmatch (got ${dbEntryUnmatched?.isReconciled})`);
  assert(dbEntryUnmatched?.matchedEntryId === null, 'DB matchedEntryId cleared after unmatch');

  const reUnmatchRes = await api(token, 'POST', `/bank-statement-entries/${entry.id}/unmatch`);
  assert(reUnmatchRes.status === 400, `Re-unmatching a non-reconciled entry rejected - status ${reUnmatchRes.status}`);

  console.log('\n--- Test 4: filter by isReconciled ---');
  const unreconciledRes = await api(token, 'GET', '/bank-statement-entries?isReconciled=false');
  const unreconciledIds = (unreconciledRes.json as any[]).map((e) => e.id);
  assert(unreconciledIds.includes(entry.id), 'Unmatched entry appears in isReconciled=false filter');
  assert(unreconciledIds.includes(entry2.id), 'Never-matched entry appears in isReconciled=false filter');

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
