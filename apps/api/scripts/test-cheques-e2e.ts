// End-to-end test for Cheques. Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-cheques-e2e.ts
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
  console.log('=== Cheques end-to-end test ===\n');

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

  const suffix = Date.now();
  const customerRes = await api(token, 'POST', '/customers', { name: `Cheque Customer ${suffix}`, creditLimit: 5000 });
  const customer = customerRes.json;
  const supplierRes = await api(token, 'POST', '/suppliers', { name: `Cheque Supplier ${suffix}` });
  const supplier = supplierRes.json;

  console.log('--- Test 1: customer payment cheque, cleared -> customer ledger + journal ---');
  const custChequeRes = await api(token, 'POST', '/cheques', {
    chequeNumber: `CHQ-C-${suffix}`,
    bankName: 'Test Bank',
    amount: 300,
    relatedType: 'CUSTOMER_PAYMENT',
    customerId: customer.id,
    issuedDate: new Date().toISOString(),
  });
  assert(custChequeRes.status === 201, `Customer cheque created (PENDING) - status ${custChequeRes.status}`);
  const custCheque = custChequeRes.json;
  assert(custCheque.status === 'PENDING', `New cheque status is PENDING (got ${custCheque.status})`);

  const missingCustomerIdRes = await api(token, 'POST', '/cheques', {
    chequeNumber: `CHQ-BAD-${suffix}`,
    bankName: 'Test Bank',
    amount: 100,
    relatedType: 'CUSTOMER_PAYMENT',
    issuedDate: new Date().toISOString(),
  });
  assert(missingCustomerIdRes.status === 400, `CUSTOMER_PAYMENT cheque without customerId rejected - status ${missingCustomerIdRes.status}`);

  const clearCustRes = await api(token, 'POST', `/cheques/${custCheque.id}/clear`);
  assert(clearCustRes.status === 201, `Clear customer cheque succeeds - status ${clearCustRes.status}`);

  const dbCustCheque = await prisma.cheque.findUnique({ where: { id: custCheque.id } });
  assert(dbCustCheque?.status === 'CLEARED', `DB cheque status is CLEARED (got ${dbCustCheque?.status})`);
  assert(dbCustCheque?.clearedDate !== null, 'DB clearedDate is set');

  const custLedgerEntry = await prisma.customerLedgerEntry.findFirst({
    where: { customerId: customer.id },
    orderBy: { createdAt: 'desc' },
  });
  assert(custLedgerEntry?.direction === 'CREDIT', `CustomerLedgerEntry direction is CREDIT (got ${custLedgerEntry?.direction})`);
  assert(Number(custLedgerEntry?.amount) === 300, `CustomerLedgerEntry amount is 300 (got ${custLedgerEntry?.amount})`);
  assert(Number(custLedgerEntry?.runningBalance) === -300, `Customer runningBalance is -300 (got ${custLedgerEntry?.runningBalance})`);

  const custJournal = await prisma.journalEntry.findFirst({
    where: { referenceType: 'CREDIT_PAYMENT', referenceId: custLedgerEntry!.id },
    include: { lines: true },
  });
  assert(!!custJournal, 'JournalEntry created for the cleared customer cheque');

  const reClearRes = await api(token, 'POST', `/cheques/${custCheque.id}/clear`);
  assert(reClearRes.status === 400, `Re-clearing an already-CLEARED cheque rejected - status ${reClearRes.status}`);

  console.log('\n--- Test 2: supplier payment cheque, bounced -> no ledger/journal effect ---');
  const supChequeRes = await api(token, 'POST', '/cheques', {
    chequeNumber: `CHQ-S-${suffix}`,
    bankName: 'Test Bank',
    amount: 150,
    relatedType: 'SUPPLIER_PAYMENT',
    supplierId: supplier.id,
    issuedDate: new Date().toISOString(),
  });
  const supCheque = supChequeRes.json;
  assert(supChequeRes.status === 201, `Supplier cheque created - status ${supChequeRes.status}`);

  const bounceRes = await api(token, 'POST', `/cheques/${supCheque.id}/bounce`);
  assert(bounceRes.status === 201, `Bounce succeeds - status ${bounceRes.status}`);

  const dbSupCheque = await prisma.cheque.findUnique({ where: { id: supCheque.id } });
  assert(dbSupCheque?.status === 'BOUNCED', `DB cheque status is BOUNCED (got ${dbSupCheque?.status})`);

  const supplierLedgerCount = await prisma.supplierLedgerEntry.count({ where: { supplierId: supplier.id } });
  assert(supplierLedgerCount === 0, `No SupplierLedgerEntry was created for the bounced cheque (count ${supplierLedgerCount})`);

  const clearBouncedRes = await api(token, 'POST', `/cheques/${supCheque.id}/clear`);
  assert(clearBouncedRes.status === 400, `Clearing an already-BOUNCED cheque rejected - status ${clearBouncedRes.status}`);

  console.log('\n--- Test 3: supplier payment cheque, cleared -> supplier ledger + journal ---');
  const supCheque2Res = await api(token, 'POST', '/cheques', {
    chequeNumber: `CHQ-S2-${suffix}`,
    bankName: 'Test Bank',
    amount: 250,
    relatedType: 'SUPPLIER_PAYMENT',
    supplierId: supplier.id,
    issuedDate: new Date().toISOString(),
  });
  const supCheque2 = supCheque2Res.json;

  const clearSup2Res = await api(token, 'POST', `/cheques/${supCheque2.id}/clear`);
  assert(clearSup2Res.status === 201, `Clear second supplier cheque succeeds - status ${clearSup2Res.status}`);

  const supLedgerEntry = await prisma.supplierLedgerEntry.findFirst({
    where: { supplierId: supplier.id },
    orderBy: { createdAt: 'desc' },
  });
  assert(supLedgerEntry?.direction === 'CREDIT', `SupplierLedgerEntry direction is CREDIT (got ${supLedgerEntry?.direction})`);
  assert(Number(supLedgerEntry?.amount) === 250, `SupplierLedgerEntry amount is 250 (got ${supLedgerEntry?.amount})`);

  const supJournal = await prisma.journalEntry.findFirst({
    where: { referenceType: 'SUPPLIER_PAYMENT', referenceId: supLedgerEntry!.id },
    include: { lines: true },
  });
  assert(!!supJournal, 'JournalEntry created for the cleared supplier cheque');
  if (supJournal) {
    const totalDebit = supJournal.lines.filter((l) => l.direction === 'DEBIT').reduce((s, l) => s + Number(l.amount), 0);
    const totalCredit = supJournal.lines.filter((l) => l.direction === 'CREDIT').reduce((s, l) => s + Number(l.amount), 0);
    assert(totalDebit === 250 && totalCredit === 250, `Supplier cheque journal balanced at 250 (Dr ${totalDebit} / Cr ${totalCredit})`);
  }

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
