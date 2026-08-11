// End-to-end test for Section 4.2: Supplier.contactPerson and
// Supplier.paymentTerms (both optional, additive). Supplier.address already
// existed before this change - included here only as a regression check.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-supplier-fields-e2e.ts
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
  console.log('=== Supplier.contactPerson / paymentTerms (4.2) - end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' } });
  if (!tenant) throw new Error('No ACTIVE tenant found');

  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');
  const adminToken = tokenFor(adminUser, tenant.id);

  const suffix = Date.now();

  console.log('\n1. Create a supplier WITH all new fields:');
  const full = await api(adminToken, 'POST', '/suppliers', {
    name: `Full Fields Supplier ${suffix}`,
    phone: '0771234567',
    email: `supplier-${suffix}@test.com`,
    address: '789 Industrial Road, Bulawayo',
    contactPerson: 'John Moyo',
    paymentTerms: 'Net 30',
  });
  assert(full.status === 201 || full.status === 200, `supplier created (got ${full.status})`);
  assert(full.json?.address === '789 Industrial Road, Bulawayo', 'address stored (regression check)');
  assert(full.json?.contactPerson === 'John Moyo', `contactPerson stored (got ${full.json?.contactPerson})`);
  assert(full.json?.paymentTerms === 'Net 30', `paymentTerms stored (got ${full.json?.paymentTerms})`);

  console.log('\n2. Create a supplier WITHOUT any of the new fields (proves nothing became required):');
  const minimal = await api(adminToken, 'POST', '/suppliers', {
    name: `Minimal Supplier ${suffix}`,
  });
  assert(minimal.status === 201 || minimal.status === 200, `supplier created with only name (got ${minimal.status})`);
  assert(minimal.json?.contactPerson === null, `contactPerson is null when omitted (got ${minimal.json?.contactPerson})`);
  assert(minimal.json?.paymentTerms === null, `paymentTerms is null when omitted (got ${minimal.json?.paymentTerms})`);
  assert(minimal.json?.address === null, 'address is null when omitted (regression check)');

  console.log('\n3. GET /suppliers/:id returns the new fields:');
  const fetched = await api(adminToken, 'GET', `/suppliers/${full.json.id}`);
  assert(fetched.status === 200, `fetch by id succeeds (got ${fetched.status})`);
  assert(fetched.json?.contactPerson === 'John Moyo', 'fetched supplier includes contactPerson');
  assert(fetched.json?.paymentTerms === 'Net 30', 'fetched supplier includes paymentTerms');

  console.log('\n4. GET /suppliers list still works and includes the new fields per row:');
  const list = await api(adminToken, 'GET', '/suppliers');
  assert(list.status === 200, `list loads (got ${list.status})`);
  const found = (list.json ?? []).find((s: any) => s.id === full.json.id);
  assert(found?.contactPerson === 'John Moyo', 'list row includes contactPerson');
  assert(found?.paymentTerms === 'Net 30', 'list row includes paymentTerms');

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
