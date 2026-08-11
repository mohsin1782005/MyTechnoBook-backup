// End-to-end test for Section 4.1: Customer.address (optional, additive).
// idNumber already existed and was already fully wired end-to-end before
// this change - this script focuses on the new address field and confirms
// nothing became required in the process.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-customer-address-e2e.ts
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
  console.log('=== Customer.address (4.1) - end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' } });
  if (!tenant) throw new Error('No ACTIVE tenant found');

  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');
  const adminToken = tokenFor(adminUser, tenant.id);

  const suffix = Date.now();

  console.log('\n1. Create a customer WITH an address:');
  const withAddress = await api(adminToken, 'POST', '/customers', {
    name: `Address Test Customer ${suffix}`,
    phone: '0771234567',
    idNumber: `ID-${suffix}`,
    address: '123 Main Street, Bulawayo',
  });
  assert(withAddress.status === 201 || withAddress.status === 200, `customer created (got ${withAddress.status})`);
  assert(withAddress.json?.address === '123 Main Street, Bulawayo', `address stored on create (got ${withAddress.json?.address})`);
  assert(withAddress.json?.idNumber === `ID-${suffix}`, 'idNumber still stored on create (regression check)');

  console.log('\n2. Create a customer WITHOUT an address (proves nothing became required):');
  const withoutAddress = await api(adminToken, 'POST', '/customers', {
    name: `No Address Test Customer ${suffix}`,
  });
  assert(withoutAddress.status === 201 || withoutAddress.status === 200, `customer created with only name (got ${withoutAddress.status})`);
  assert(withoutAddress.json?.address === null, `address is null when omitted (got ${withoutAddress.json?.address})`);

  console.log('\n3. GET /customers/:id returns the address:');
  const fetched = await api(adminToken, 'GET', `/customers/${withAddress.json.id}`);
  assert(fetched.status === 200, `fetch by id succeeds (got ${fetched.status})`);
  assert(fetched.json?.address === '123 Main Street, Bulawayo', 'fetched customer includes address');

  console.log('\n4. PATCH /customers/:id updates the address:');
  const updated = await api(adminToken, 'PATCH', `/customers/${withoutAddress.json.id}`, {
    address: '456 Second Avenue, Harare',
  });
  assert(updated.status === 200, `patch succeeds (got ${updated.status})`);
  assert(updated.json?.address === '456 Second Avenue, Harare', `address updated (got ${updated.json?.address})`);
  assert(updated.json?.name === `No Address Test Customer ${suffix}`, 'name untouched by an address-only patch');

  console.log('\n5. GET /customers list still works and includes address per row:');
  const list = await api(adminToken, 'GET', `/customers?search=${encodeURIComponent(`Address Test Customer ${suffix}`)}`);
  assert(list.status === 200, `list loads (got ${list.status})`);
  const found = (list.json?.data ?? []).find((c: any) => c.id === withAddress.json.id);
  assert(found?.address === '123 Main Street, Bulawayo', 'list row includes the stored address');

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
