// End-to-end test for Section 2.2: two credential-delivery paths on Add
// Staff (email present -> existing invite flow; no email -> generated
// Staff ID + temp password, no email attempt).
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-staff-credential-paths-e2e.ts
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
  console.log('=== Staff credential-delivery paths (Section 2.2) end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE' },
    include: { branches: true },
  });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const branch = tenant.branches[0];
  if (!branch) throw new Error('No branch found for this tenant');
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');
  const adminToken = jwt.sign(
    { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );

  const suffix = Date.now();

  console.log('\n1. Add Staff with a real email - existing path, unchanged behavior:');
  const withEmail = await api(adminToken, 'POST', '/staff', {
    name: `Real Email Staff ${suffix}`,
    email: `real-email-${suffix}@test.com`,
    role: 'CASHIER',
    branchId: branch.id,
  });
  assert(withEmail.status === 201 || withEmail.status === 200, `staff created (got ${withEmail.status})`);
  assert(
    withEmail.json?.email === `real-email-${suffix}@test.com`,
    `email stored exactly as given (got ${withEmail.json?.email})`,
  );
  assert(withEmail.json?.usedGeneratedId === false, `usedGeneratedId is false (got ${withEmail.json?.usedGeneratedId})`);
  assert(typeof withEmail.json?.tempPassword === 'string' && withEmail.json.tempPassword.length > 0, 'tempPassword returned');

  console.log('\n2. Add Staff with NO email - generated Staff ID path:');
  const noEmail = await api(adminToken, 'POST', '/staff', {
    name: `No Email Staff ${suffix}`,
    role: 'CASHIER',
    branchId: branch.id,
  });
  assert(noEmail.status === 201 || noEmail.status === 200, `staff created (got ${noEmail.status}: ${JSON.stringify(noEmail.json)})`);
  assert(noEmail.json?.usedGeneratedId === true, `usedGeneratedId is true (got ${noEmail.json?.usedGeneratedId})`);
  assert(
    /^staff\d{6}@staff\.yourpos\.internal$/.test(noEmail.json?.email ?? ''),
    `generated a Staff-ID-shaped identifier (got ${noEmail.json?.email})`,
  );
  assert(typeof noEmail.json?.tempPassword === 'string' && noEmail.json.tempPassword.length > 0, 'tempPassword returned');

  console.log('\n3. The generated Staff ID actually logs in with the returned temp password:');
  const loginResult = await api('', 'POST', '/auth/login', {
    email: noEmail.json.email,
    password: noEmail.json.tempPassword,
  });
  assert(
    loginResult.status === 200 || loginResult.status === 201,
    `login succeeds with generated Staff ID + temp password (got ${loginResult.status}: ${JSON.stringify(loginResult.json)})`,
  );
  assert(loginResult.json?.user?.name === `No Email Staff ${suffix}`, 'logged-in user matches the created staff member');

  console.log('\n4. Two no-email staff members get distinct generated IDs:');
  const noEmail2 = await api(adminToken, 'POST', '/staff', {
    name: `No Email Staff 2 ${suffix}`,
    role: 'CASHIER',
    branchId: branch.id,
  });
  assert(
    noEmail2.json?.email !== noEmail.json?.email,
    `distinct Staff IDs generated (${noEmail.json?.email} vs ${noEmail2.json?.email})`,
  );

  console.log('\n5. Duplicate real email is still rejected (existing behavior unchanged):');
  const dupe = await api(adminToken, 'POST', '/staff', {
    name: 'Duplicate Attempt',
    email: `real-email-${suffix}@test.com`,
    role: 'CASHIER',
    branchId: branch.id,
  });
  assert(dupe.status === 409, `duplicate email rejected with 409 (got ${dupe.status})`);

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
