// End-to-end test for tax rate hard-delete: allowed only when the rate has
// never been referenced by a real order/return line - otherwise rejected
// with a clear message, and the deactivate-only path still works
// unaffected. Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-tax-rate-delete-e2e.ts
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

function mint(userId: string, email: string, role: string, tenantId: string | null) {
  return jwt.sign({ sub: userId, email, role, tenantId }, process.env.JWT_SECRET as string, {
    expiresIn: '1h',
  });
}

async function api(token: string | null, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function main() {
  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE', trialEndsAt: null },
    orderBy: { createdAt: 'asc' },
  });
  if (!tenant) throw new Error('No full-access ACTIVE tenant found to test against.');
  const admin = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN', isActive: true } });
  const branch = await prisma.branch.findFirst({ where: { tenantId: tenant.id } });
  if (!admin || !branch) throw new Error('Tenant is missing an admin/branch fixture.');
  const till = await prisma.till.findFirst({ where: { branchId: branch.id } });
  if (!till) throw new Error('Branch has no till fixture.');

  console.log(`Using tenant: ${tenant.name} (${tenant.id})\n`);

  const adminToken = mint(admin.id, admin.email, 'ADMIN', tenant.id);
  await api(adminToken, 'POST', '/accounting/chart-of-accounts/seed');

  // --- 1. Unused rate deletes cleanly ---
  console.log('1. Tax rate hard-delete - unused rate');
  const unusedRate = await api(adminToken, 'POST', '/tax-rates', { name: `Unused Rate ${Date.now()}`, rate: 10 });
  assert(unusedRate.status === 201, `unused rate created, got ${unusedRate.status}`);
  const deleteUnused = await api(adminToken, 'DELETE', `/tax-rates/${unusedRate.data.id}`);
  assert(deleteUnused.status === 200, `unused rate deleted, got ${deleteUnused.status}: ${JSON.stringify(deleteUnused.data)}`);
  const goneCheck = await api(adminToken, 'GET', `/tax-rates/${unusedRate.data.id}`);
  assert(goneCheck.status === 404, `deleted rate no longer exists, got ${goneCheck.status}`);
  console.log();

  // --- 2. Used rate is blocked with a clear message ---
  console.log('2. Tax rate hard-delete - used rate blocked');
  const usedRate = await api(adminToken, 'POST', '/tax-rates', { name: `Used Rate ${Date.now()}`, rate: 15 });
  const taxedProduct = await api(adminToken, 'POST', '/products', {
    name: `Delete Test Product ${Date.now()}`,
    unitPrice: 100,
    taxRateId: usedRate.data.id,
    branchId: branch.id,
    quantity: 50,
  });
  const order = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: taxedProduct.data.id, quantity: 1, unitPrice: 100 }],
  });
  assert(order.status === 201, `order using the rate created, got ${order.status}`);

  const deleteUsed = await api(adminToken, 'DELETE', `/tax-rates/${usedRate.data.id}`);
  assert(deleteUsed.status === 400, `used rate delete rejected with 400, got ${deleteUsed.status}`);
  assert(
    /used on \d+ order\/return line|deactivate/i.test(deleteUsed.data?.message ?? ''),
    `rejection message is clear and mentions usage/deactivate (got: "${deleteUsed.data?.message}")`,
  );
  const stillThere = await api(adminToken, 'GET', `/tax-rates/${usedRate.data.id}`);
  assert(stillThere.status === 200, `used rate still exists after blocked delete, got ${stillThere.status}`);

  // Deactivate-only path still works, unaffected by this change.
  const deactivate = await api(adminToken, 'PATCH', `/tax-rates/${usedRate.data.id}`, { isActive: false });
  assert(deactivate.status === 200 && deactivate.data.isActive === false, 'used rate can still be deactivated instead');
  console.log();

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main()
  .catch((e) => {
    console.error('Script error:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
