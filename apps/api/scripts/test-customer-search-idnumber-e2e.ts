// End-to-end test for Section 4.3: GET /customers?search= now also matches
// idNumber, not just name/phone - the backend piece behind the shared
// CustomerSelect's "search by name AND customer ID" requirement.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-customer-search-idnumber-e2e.ts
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
  console.log('=== GET /customers?search= now matches idNumber (4.3) - end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' } });
  if (!tenant) throw new Error('No ACTIVE tenant found');

  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');
  const adminToken = tokenFor(adminUser, tenant.id);

  const suffix = Date.now();
  const uniqueIdNumber = `SEARCHTEST-${suffix}`;

  console.log('\n1. Create a customer with a distinctive idNumber and an unrelated name/phone:');
  const created = await api(adminToken, 'POST', '/customers', {
    name: `Zzz Unrelated Name ${suffix}`,
    phone: '0700000000',
    idNumber: uniqueIdNumber,
  });
  assert(created.status === 201 || created.status === 200, `customer created (got ${created.status})`);

  console.log('\n2. Searching by the idNumber (not name or phone) finds them:');
  const byIdNumber = await api(adminToken, 'GET', `/customers?search=${encodeURIComponent(uniqueIdNumber)}`);
  assert(byIdNumber.status === 200, `search succeeds (got ${byIdNumber.status})`);
  const foundById = (byIdNumber.json?.data ?? []).some((c: any) => c.id === created.json.id);
  assert(foundById, 'search by idNumber returns the matching customer');

  console.log('\n3. Searching by a partial idNumber substring still finds them:');
  const byPartial = await api(adminToken, 'GET', `/customers?search=${encodeURIComponent(`SEARCHTEST-${suffix}`.slice(0, 8))}`);
  const foundByPartial = (byPartial.json?.data ?? []).some((c: any) => c.id === created.json.id);
  assert(foundByPartial, 'search by a partial idNumber substring still matches (case-insensitive contains)');

  console.log('\n4. Searching by name still works (regression check on the existing OR clause):');
  const byName = await api(adminToken, 'GET', `/customers?search=${encodeURIComponent(`Zzz Unrelated Name ${suffix}`)}`);
  const foundByName = (byName.json?.data ?? []).some((c: any) => c.id === created.json.id);
  assert(foundByName, 'search by name still matches');

  console.log('\n5. Searching by phone still works (regression check):');
  const byPhone = await api(adminToken, 'GET', `/customers?search=0700000000`);
  const foundByPhone = (byPhone.json?.data ?? []).some((c: any) => c.id === created.json.id);
  assert(foundByPhone, 'search by phone still matches');

  console.log('\n6. A search matching nothing returns an empty list, not an error:');
  const noMatch = await api(adminToken, 'GET', `/customers?search=${encodeURIComponent(`NOPE-${suffix}-NOTHING`)}`);
  assert(noMatch.status === 200, `no-match search still returns 200 (got ${noMatch.status})`);
  assert((noMatch.json?.data ?? []).length === 0, 'no-match search returns an empty array');

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
