// End-to-end test for Section 2's Ex-Staff feature: delete (distinct from
// deactivate), the active/Ex-Staff list split, login blocking, guard
// rails, and the email-reuse-after-delete scenario the partial unique
// index exists for.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-ex-staff-e2e.ts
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
  console.log('=== Ex-Staff (Section 2) end-to-end test ===\n');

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
  const sharedEmail = `reused-${suffix}@test.com`;

  console.log('\n1. Create a staff member to delete:');
  const created = await api(adminToken, 'POST', '/staff', {
    name: `Doomed Cashier ${suffix}`,
    email: sharedEmail,
    role: 'CASHIER',
    branchId: branch.id,
  });
  assert(created.status === 201 || created.status === 200, `staff created (got ${created.status})`);
  const doomedId = created.json.id;
  const doomedPassword = created.json.tempPassword;

  console.log('\n2. Doomed staff appears in GET /staff (active list):');
  const beforeDelete = await api(adminToken, 'GET', '/staff');
  assert(
    beforeDelete.json.some((u: any) => u.id === doomedId),
    'appears in the active staff list before deletion',
  );

  console.log('\n3. Delete the staff member:');
  const deleteResult = await api(adminToken, 'PATCH', `/staff/${doomedId}/delete`);
  assert(deleteResult.status === 200 || deleteResult.status === 201, `delete succeeds (got ${deleteResult.status})`);
  assert(!!deleteResult.json?.deletedAt, 'deletedAt is set on the response');

  console.log('\n4. Doomed staff no longer appears in GET /staff (active list):');
  const afterDelete = await api(adminToken, 'GET', '/staff');
  assert(
    !afterDelete.json.some((u: any) => u.id === doomedId),
    'no longer in the active staff list',
  );

  console.log('\n5. Doomed staff now appears in GET /staff/ex-staff:');
  const exStaffList = await api(adminToken, 'GET', '/staff/ex-staff');
  const exEntry = exStaffList.json.find((u: any) => u.id === doomedId);
  assert(!!exEntry, 'appears in the Ex-Staff list');
  assert(!!exEntry?.deletedAt, 'Ex-Staff entry has a deletedAt timestamp');

  console.log('\n6. Deleted staff member can no longer log in:');
  const loginAttempt = await api('', 'POST', '/auth/login', {
    email: sharedEmail,
    password: doomedPassword,
  });
  assert(loginAttempt.status === 401, `login rejected with 401 (got ${loginAttempt.status})`);

  console.log('\n7. Deleting the same staff member again is rejected (not a silent no-op):');
  const doubleDelete = await api(adminToken, 'PATCH', `/staff/${doomedId}/delete`);
  assert(doubleDelete.status === 400, `second delete rejected with 400 (got ${doubleDelete.status})`);

  console.log('\n8. A genuinely new hire can reuse the deleted account\'s exact email:');
  const reuse = await api(adminToken, 'POST', '/staff', {
    name: `Replacement Cashier ${suffix}`,
    email: sharedEmail,
    role: 'CASHIER',
    branchId: branch.id,
  });
  assert(
    reuse.status === 201 || reuse.status === 200,
    `new staff created with the same email as the deleted one (got ${reuse.status}: ${JSON.stringify(reuse.json)})`,
  );
  assert(reuse.json?.id !== doomedId, 'new account has a different id - not reactivated/merged');
  assert(
    reuse.json?.name === `Replacement Cashier ${suffix}`,
    'new account has its own name, unrelated to the deleted one',
  );

  console.log('\n9. The old Ex-Staff record is untouched by the new hire (still there, same data):');
  const exStaffAfterReuse = await api(adminToken, 'GET', '/staff/ex-staff');
  const stillThere = exStaffAfterReuse.json.find((u: any) => u.id === doomedId);
  assert(!!stillThere, 'original deleted record still present in Ex-Staff');
  assert(stillThere?.email === sharedEmail, "original record's email is untouched (not mangled)");

  console.log('\n10. Cannot delete your own account:');
  const selfDelete = await api(adminToken, 'PATCH', `/staff/${adminUser.id}/delete`);
  assert(selfDelete.status === 400, `self-delete rejected with 400 (got ${selfDelete.status})`);

  console.log('\n11. Deactivate/Reactivate still work unaffected (regression check):');
  const regressionStaff = await api(adminToken, 'POST', '/staff', {
    name: `Regression Check ${suffix}`,
    email: `regression-${suffix}@test.com`,
    role: 'CASHIER',
    branchId: branch.id,
  });
  const regressionId = regressionStaff.json.id;
  const deactivate = await api(adminToken, 'PATCH', `/staff/${regressionId}/deactivate`);
  assert(deactivate.status === 200 || deactivate.status === 201, `deactivate still works (got ${deactivate.status})`);
  assert(deactivate.json?.isActive === false, 'isActive set to false');
  assert(deactivate.json?.deletedAt == null, 'deletedAt untouched by deactivate');
  const reactivate = await api(adminToken, 'PATCH', `/staff/${regressionId}/reactivate`);
  assert(reactivate.status === 200 || reactivate.status === 201, `reactivate still works (got ${reactivate.status})`);
  assert(reactivate.json?.isActive === true, 'isActive set back to true');
  const stillActiveList = await api(adminToken, 'GET', '/staff');
  assert(
    stillActiveList.json.some((u: any) => u.id === regressionId),
    'a deactivated (not deleted) staff member still shows in the active Staff list',
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
