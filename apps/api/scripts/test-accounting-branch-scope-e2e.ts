// End-to-end test for Section 3.1: Accounting Dashboard branch-scoping
// for MANAGER. Journal Entries + Income Statement are branch-filtered;
// Trial Balance/Balance Sheet/Cash Flow stay tenant-wide for every role;
// tenant-wide entries (manual corrections) are excluded from a Manager's
// branch view; Admin is completely unaffected.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-accounting-branch-scope-e2e.ts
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
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

function tokenFor(
  user: { id: string; email: string; role: string },
  tenantId: string,
) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, tenantId },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );
}

async function main() {
  console.log(
    '=== Accounting Dashboard branch-scoping for MANAGER (3.1) - end-to-end test ===\n',
  );

  // Robustness fix: many other scripts in this session register their own
  // fresh, minimal (often branch-less or single-branch) tenants - a plain
  // findFirst({status: 'ACTIVE'}) can land on one of those and this test
  // specifically needs two branches, each with a till. Scan candidates
  // instead of trusting the first one found.
  const candidates = await prisma.tenant.findMany({
    where: { status: 'ACTIVE' },
    include: { branches: { include: { tills: true } } },
  });
  const tenant = candidates.find(
    (t) => t.branches.filter((b) => b.tills.length > 0).length >= 2,
  );
  if (!tenant)
    throw new Error(
      'No ACTIVE tenant with two branches (each with a till) found',
    );
  const branchA = tenant.branches.find((b) => b.tills.length > 0)!;
  const branchB = tenant.branches.find(
    (b) => b.id !== branchA.id && b.tills.length > 0,
  )!;
  const tillA = branchA.tills[0];
  const tillB = branchB.tills[0];

  const adminUser = await prisma.user.findFirst({
    where: { tenantId: tenant.id, role: 'ADMIN' },
  });
  if (!adminUser) throw new Error('No ADMIN user found');
  const adminToken = tokenFor(adminUser, tenant.id);

  const suffix = Date.now();

  // Manager assigned to branchA.
  const managerCreate = await api(adminToken, 'POST', '/staff', {
    name: `Accounting Test Manager ${suffix}`,
    email: `accounting-manager-${suffix}@test.com`,
    role: 'MANAGER',
    branchId: branchA.id,
  });
  const managerToken = tokenFor(
    {
      id: managerCreate.json.id,
      email: managerCreate.json.email,
      role: 'MANAGER',
    },
    tenant.id,
  );

  const product = await prisma.product.create({
    data: {
      tenantId: tenant.id,
      name: `Accounting Test Product ${suffix}`,
      unitPrice: 100,
    },
  });
  await prisma.branchInventory.createMany({
    data: [
      {
        tenantId: tenant.id,
        branchId: branchA.id,
        productId: product.id,
        quantity: 50,
      },
      {
        tenantId: tenant.id,
        branchId: branchB.id,
        productId: product.id,
        quantity: 50,
      },
    ],
  });

  console.log("\n1. A sale at branchA (Manager's own branch):");
  const saleA = await api(adminToken, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: tillA.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 100 }],
  });
  assert(
    saleA.status === 201 || saleA.status === 200,
    `sale at branchA created (got ${saleA.status})`,
  );

  console.log('\n2. A sale at branchB (a DIFFERENT branch):');
  const saleB = await api(adminToken, 'POST', '/orders', {
    branchId: branchB.id,
    tillId: tillB.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 100 }],
  });
  assert(
    saleB.status === 201 || saleB.status === 200,
    `sale at branchB created (got ${saleB.status})`,
  );

  console.log('\n3. A tenant-wide manual correction entry (no branch at all):');
  const correction = await api(
    adminToken,
    'POST',
    '/accounting/journal-entries/correction',
    {
      description: `Test correction ${suffix}`,
      debitAccountCode: '5050',
      creditAccountCode: '1000',
      amount: 5,
    },
  );
  assert(
    correction.status === 201 || correction.status === 200,
    `correction created (got ${correction.status}: ${JSON.stringify(correction.json)})`,
  );

  console.log(
    '\n4. The sale journal entries actually got tagged with the right branch:',
  );
  const entryA = await prisma.journalEntry.findFirst({
    where: {
      tenantId: tenant.id,
      referenceType: 'ORDER',
      referenceId: saleA.json.id,
    },
  });
  const entryB = await prisma.journalEntry.findFirst({
    where: {
      tenantId: tenant.id,
      referenceType: 'ORDER',
      referenceId: saleB.json.id,
    },
  });
  assert(
    entryA?.branchId === branchA.id,
    `branchA's sale entry tagged with branchA (got ${entryA?.branchId})`,
  );
  assert(
    entryB?.branchId === branchB.id,
    `branchB's sale entry tagged with branchB (got ${entryB?.branchId})`,
  );

  console.log(
    '\n5. Manager (branchA) GET /accounting/journal-entries - only sees branchA, not branchB or the correction:',
  );
  const managerEntries = await api(
    managerToken,
    'GET',
    '/accounting/journal-entries',
  );
  assert(
    managerEntries.status === 200,
    `manager can load journal entries (got ${managerEntries.status})`,
  );
  const managerIds = (managerEntries.json ?? []).map((e: any) => e.id);
  assert(managerIds.includes(entryA!.id), "includes branchA's sale entry");
  assert(
    !managerIds.includes(entryB!.id),
    "does NOT include branchB's sale entry",
  );
  assert(
    !(managerEntries.json ?? []).some(
      (e: any) => e.description === correction.json.description,
    ),
    'does NOT include the tenant-wide manual correction',
  );

  console.log(
    '\n6. Admin GET /accounting/journal-entries - sees everything, unaffected:',
  );
  const adminEntries = await api(
    adminToken,
    'GET',
    '/accounting/journal-entries',
  );
  const adminIds = (adminEntries.json ?? []).map((e: any) => e.id);
  assert(adminIds.includes(entryA!.id), "admin sees branchA's entry");
  assert(adminIds.includes(entryB!.id), "admin sees branchB's entry too");
  assert(
    (adminEntries.json ?? []).some(
      (e: any) => e.description === correction.json.description,
    ),
    'admin sees the tenant-wide correction too',
  );

  console.log(
    '\n7. Manager GET /accounting/income-statement - revenue reflects only branchA:',
  );
  const today = new Date();
  const from = new Date(today.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const to = new Date(today.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const managerIncome = await api(
    managerToken,
    'GET',
    `/accounting/income-statement?fromDate=${from}&toDate=${to}`,
  );
  assert(
    managerIncome.status === 200,
    `manager income statement loads (got ${managerIncome.status})`,
  );

  const adminIncome = await api(
    adminToken,
    'GET',
    `/accounting/income-statement?fromDate=${from}&toDate=${to}`,
  );
  assert(
    adminIncome.json?.revenue?.total > managerIncome.json?.revenue?.total,
    `admin's tenant-wide revenue (${adminIncome.json?.revenue?.total}) exceeds manager's branch-only revenue (${managerIncome.json?.revenue?.total})`,
  );

  console.log(
    '\n8. Manager GET /accounting/trial-balance is NOT branch-filtered (stays tenant-wide):',
  );
  const managerTrial = await api(
    managerToken,
    'GET',
    '/accounting/trial-balance',
  );
  const adminTrial = await api(adminToken, 'GET', '/accounting/trial-balance');
  assert(
    managerTrial.status === 200,
    `manager can load trial balance (got ${managerTrial.status})`,
  );
  const managerCashRow = (managerTrial.json ?? []).find(
    (r: any) => r.accountCode === '1000',
  );
  const adminCashRow = (adminTrial.json ?? []).find(
    (r: any) => r.accountCode === '1000',
  );
  assert(
    managerCashRow?.totalDebits === adminCashRow?.totalDebits,
    `manager's and admin's Cash account totals match - not branch-filtered (manager ${managerCashRow?.totalDebits} vs admin ${adminCashRow?.totalDebits})`,
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
