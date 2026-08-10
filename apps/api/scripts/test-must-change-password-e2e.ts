// End-to-end test for Section 2.3: forced password change on first login
// for staff created via the manual-credential (generated Staff ID) path.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-must-change-password-e2e.ts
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
  console.log('=== Force password change on first login (Section 2.3) end-to-end test ===\n');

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

  // Assigned a branch here deliberately - this test is about
  // mustChangePassword specifically, and a *separate*, pre-existing guard
  // (BranchScopeGuard) independently blocks a branch-less MANAGER/CASHIER
  // from everything except change-password too (see the
  // AllowBeforeAccountSetup fix). That interaction is real and worth
  // knowing about, but conflating it into every assertion here would
  // muddy what each one is actually proving.
  console.log('\n1. Add a staff member via the manual-credential (no-email) path:');
  const created = await api(adminToken, 'POST', '/staff', {
    name: `Must Change ${suffix}`,
    role: 'CASHIER',
    branchId: branch.id,
  });
  assert(created.status === 201 || created.status === 200, `staff created (got ${created.status})`);
  assert(created.json?.mustChangePassword === true, 'mustChangePassword is true on the created record');
  const staffId = created.json.email;
  const tempPassword = created.json.tempPassword;

  console.log('\n2. That staff member logs in - response says mustChangePassword: true:');
  const loginResult = await api('', 'POST', '/auth/login', {
    email: staffId,
    password: tempPassword,
  });
  assert(loginResult.status === 200 || loginResult.status === 201, `login succeeds (got ${loginResult.status})`);
  assert(loginResult.json?.user?.mustChangePassword === true, 'login response flags mustChangePassword: true');
  const staffToken = loginResult.json.accessToken;

  console.log('\n3. That token is blocked from an unrelated endpoint (GET /branches):');
  const blocked = await api(staffToken, 'GET', '/branches');
  assert(blocked.status === 403, `blocked with 403 (got ${blocked.status}: ${JSON.stringify(blocked.json)})`);

  console.log('\n4. The same token CAN still reach POST /auth/change-password:');
  const changeAttempt = await api(staffToken, 'POST', '/auth/change-password', {
    currentPassword: tempPassword,
    newPassword: 'BrandNewPass123',
  });
  assert(
    changeAttempt.status === 200 || changeAttempt.status === 201,
    `change-password succeeds despite the flag (got ${changeAttempt.status}: ${JSON.stringify(changeAttempt.json)})`,
  );

  console.log('\n5. The SAME token (not re-logged-in) can now reach GET /branches:');
  const unblocked = await api(staffToken, 'GET', '/branches');
  assert(
    unblocked.status === 200,
    `no longer blocked - guard re-checks fresh DB state per request, not a JWT claim (got ${unblocked.status})`,
  );

  console.log('\n5b. A BRANCH-LESS staff member can still reach change-password (defense in depth for legacy data):');
  // "Branch required for Cashier/Manager" (a later fix) now means the API
  // itself won't ever create a new branch-less Cashier/Manager - the
  // scenario this step tests can no longer happen through normal
  // creation. It's still worth proving the BranchScopeGuard exemption
  // holds regardless, for any account that ends up branch-less some
  // other way (pre-existing data from before that fix, a branch later
  // removed, etc.) - so this creates a normal, valid Cashier with a
  // branch, then clears branchId directly via Prisma to simulate that
  // state without going through the (now-blocking) API.
  const noBranchStaff = await api(adminToken, 'POST', '/staff', {
    name: `No Branch ${suffix}`,
    role: 'CASHIER',
    branchId: branch.id,
  });
  await prisma.user.update({ where: { id: noBranchStaff.json.id }, data: { branchId: null } });
  const noBranchLogin = await api('', 'POST', '/auth/login', {
    email: noBranchStaff.json.email,
    password: noBranchStaff.json.tempPassword,
  });
  const noBranchToken = noBranchLogin.json.accessToken;
  const noBranchBlocked = await api(noBranchToken, 'GET', '/branches');
  assert(
    noBranchBlocked.status === 403,
    `branch-less staff still blocked from unrelated endpoints (got ${noBranchBlocked.status})`,
  );
  const noBranchChangePw = await api(noBranchToken, 'POST', '/auth/change-password', {
    currentPassword: noBranchStaff.json.tempPassword,
    newPassword: 'AnotherNewPass456',
  });
  assert(
    noBranchChangePw.status === 200 || noBranchChangePw.status === 201,
    `but change-password itself stays reachable even with no branch assigned (got ${noBranchChangePw.status}: ${JSON.stringify(noBranchChangePw.json)})`,
  );

  console.log('\n6. A fresh login with the NEW password also shows mustChangePassword: false:');
  const reLogin = await api('', 'POST', '/auth/login', {
    email: staffId,
    password: 'BrandNewPass123',
  });
  assert(reLogin.status === 200 || reLogin.status === 201, `re-login with new password succeeds (got ${reLogin.status})`);
  assert(reLogin.json?.user?.mustChangePassword === false, 'mustChangePassword is now false');

  console.log('\n7. Old temp password no longer works (real password change, not just flag-clearing):');
  const oldPwLogin = await api('', 'POST', '/auth/login', {
    email: staffId,
    password: tempPassword,
  });
  assert(oldPwLogin.status === 401, `old temp password rejected (got ${oldPwLogin.status})`);

  console.log('\n8. A real-email staff member is unaffected - mustChangePassword stays false:');
  const realEmailStaff = await api(adminToken, 'POST', '/staff', {
    name: `Real Email ${suffix}`,
    email: `real-2.3-${suffix}@test.com`,
    role: 'CASHIER',
    branchId: branch.id,
  });
  assert(
    realEmailStaff.json?.mustChangePassword === false,
    `real-email path leaves mustChangePassword false (got ${realEmailStaff.json?.mustChangePassword})`,
  );
  const realToken = tokenFor(
    { id: realEmailStaff.json.id, email: realEmailStaff.json.email, role: 'CASHIER' },
    tenant.id,
  );
  const realStaffAccess = await api(realToken, 'GET', '/branches');
  assert(realStaffAccess.status === 200, `real-email staff not blocked from other endpoints (got ${realStaffAccess.status})`);

  console.log('\n9. Admin (regression check) is completely unaffected:');
  const adminAccess = await api(adminToken, 'GET', '/branches');
  assert(adminAccess.status === 200, `admin access unaffected (got ${adminAccess.status})`);

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
