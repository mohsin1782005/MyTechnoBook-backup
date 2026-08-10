// End-to-end test for the "branch required for Cashier/Manager" fix -
// a Cashier/Manager with no branch assigned broke POS ("Could not load
// branches") and was independently blocked from almost everything by
// BranchScopeGuard. Enforced server-side (a direct API call can't bypass
// it) and mirrored in the Add Staff form for immediate feedback.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-staff-branch-required-e2e.ts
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
  console.log('=== Branch required for Cashier/Manager on Add Staff - end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE' },
    include: { branches: true },
  });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const branch = tenant.branches[0];
  if (!branch) throw new Error('No branch found for this tenant');
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');
  const adminToken = tokenFor(adminUser, tenant.id);

  const suffix = Date.now();

  console.log('\n1. CASHIER with a real email, no branch - rejected:');
  const cashierNoBranch = await api(adminToken, 'POST', '/staff', {
    name: `Branchless Cashier ${suffix}`,
    email: `branchless-cashier-${suffix}@test.com`,
    role: 'CASHIER',
  });
  assert(cashierNoBranch.status === 400, `rejected with 400 (got ${cashierNoBranch.status})`);
  assert(
    /branch is required/i.test(cashierNoBranch.json?.message ?? ''),
    'error message mentions branch is required',
  );

  console.log('\n2. MANAGER with a real email, no branch - rejected:');
  const managerNoBranch = await api(adminToken, 'POST', '/staff', {
    name: `Branchless Manager ${suffix}`,
    email: `branchless-manager-${suffix}@test.com`,
    role: 'MANAGER',
  });
  assert(managerNoBranch.status === 400, `rejected with 400 (got ${managerNoBranch.status})`);

  console.log('\n3. CASHIER via the manual-credential (no-email) path, no branch - ALSO rejected (2.2 regression check):');
  const cashierNoEmailNoBranch = await api(adminToken, 'POST', '/staff', {
    name: `Branchless No-Email Cashier ${suffix}`,
    role: 'CASHIER',
  });
  assert(
    cashierNoEmailNoBranch.status === 400,
    `rejected with 400 regardless of credential path (got ${cashierNoEmailNoBranch.status})`,
  );

  console.log('\n4. CASHIER with a branch assigned - succeeds:');
  const cashierWithBranch = await api(adminToken, 'POST', '/staff', {
    name: `Branched Cashier ${suffix}`,
    email: `branched-cashier-${suffix}@test.com`,
    role: 'CASHIER',
    branchId: branch.id,
  });
  assert(
    cashierWithBranch.status === 201 || cashierWithBranch.status === 200,
    `succeeds with a branch (got ${cashierWithBranch.status}: ${JSON.stringify(cashierWithBranch.json)})`,
  );

  console.log('\n5. MANAGER via the manual-credential path WITH a branch - succeeds (2.2 regression check):');
  const managerNoEmailWithBranch = await api(adminToken, 'POST', '/staff', {
    name: `Branched No-Email Manager ${suffix}`,
    role: 'MANAGER',
    branchId: branch.id,
  });
  assert(
    managerNoEmailWithBranch.status === 201 || managerNoEmailWithBranch.status === 200,
    `succeeds with a branch on the no-email path too (got ${managerNoEmailWithBranch.status})`,
  );
  assert(
    managerNoEmailWithBranch.json?.usedGeneratedId === true,
    'still correctly used the generated-Staff-ID path (2.2 unaffected)',
  );

  console.log('\n6. ADMIN with no branch - still succeeds, unaffected (regression check):');
  const adminNoBranch = await api(adminToken, 'POST', '/staff', {
    name: `Branchless Admin ${suffix}`,
    email: `branchless-admin-${suffix}@test.com`,
    role: 'ADMIN',
  });
  assert(
    adminNoBranch.status === 201 || adminNoBranch.status === 200,
    `Admin creation without a branch still succeeds (got ${adminNoBranch.status})`,
  );
  assert(adminNoBranch.json?.branchId == null, 'Admin has no branchId, as expected');

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
