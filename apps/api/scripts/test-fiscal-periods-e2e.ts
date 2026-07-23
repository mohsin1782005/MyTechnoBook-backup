// End-to-end test for Fiscal Periods. Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-fiscal-periods-e2e.ts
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
  console.log('=== Fiscal Periods end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' } });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');

  const token = jwt.sign(
    { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );

  const suffix = Date.now();

  console.log('--- Test 1: create + overlap rejection ---');
  const janRes = await api(token, 'POST', '/fiscal-periods', {
    name: `January ${suffix}`,
    startDate: '2026-01-01T00:00:00.000Z',
    endDate: '2026-01-31T23:59:59.000Z',
  });
  assert(janRes.status === 201, `January period created - status ${janRes.status}`);
  const jan = janRes.json;

  const dbPeriod = await prisma.fiscalPeriod.findUnique({ where: { id: jan.id } });
  assert(dbPeriod?.isClosed === false, `DB isClosed false by default (got ${dbPeriod?.isClosed})`);

  const overlapRes = await api(token, 'POST', '/fiscal-periods', {
    name: `Overlapping ${suffix}`,
    startDate: '2026-01-15T00:00:00.000Z',
    endDate: '2026-02-15T00:00:00.000Z',
  });
  assert(overlapRes.status === 400, `Overlapping period rejected - status ${overlapRes.status}`);

  const invalidRangeRes = await api(token, 'POST', '/fiscal-periods', {
    name: `Invalid range ${suffix}`,
    startDate: '2026-03-01T00:00:00.000Z',
    endDate: '2026-02-01T00:00:00.000Z',
  });
  assert(invalidRangeRes.status === 400, `startDate after endDate rejected - status ${invalidRangeRes.status}`);

  const febRes = await api(token, 'POST', '/fiscal-periods', {
    name: `February ${suffix}`,
    startDate: '2026-02-01T00:00:00.000Z',
    endDate: '2026-02-28T23:59:59.000Z',
  });
  assert(febRes.status === 201, `Non-overlapping February period created - status ${febRes.status}`);

  console.log('\n--- Test 2: close, then re-close rejection ---');
  const closeRes = await api(token, 'POST', `/fiscal-periods/${jan.id}/close`);
  assert(closeRes.status === 201, `Close succeeds - status ${closeRes.status}`);

  const dbPeriodClosed = await prisma.fiscalPeriod.findUnique({ where: { id: jan.id } });
  assert(dbPeriodClosed?.isClosed === true, `DB isClosed true after close (got ${dbPeriodClosed?.isClosed})`);
  assert(dbPeriodClosed?.closedAt !== null, 'DB closedAt is set');
  assert(dbPeriodClosed?.closedBy === adminUser.id, `DB closedBy is the admin user (got ${dbPeriodClosed?.closedBy})`);

  const reCloseRes = await api(token, 'POST', `/fiscal-periods/${jan.id}/close`);
  assert(reCloseRes.status === 400, `Re-closing an already-closed period rejected - status ${reCloseRes.status}`);

  console.log('\n--- Test 3: reopen, then re-reopen rejection ---');
  const reopenRes = await api(token, 'POST', `/fiscal-periods/${jan.id}/reopen`);
  assert(reopenRes.status === 201, `Reopen succeeds - status ${reopenRes.status}`);

  const dbPeriodReopened = await prisma.fiscalPeriod.findUnique({ where: { id: jan.id } });
  assert(dbPeriodReopened?.isClosed === false, `DB isClosed false after reopen (got ${dbPeriodReopened?.isClosed})`);
  assert(dbPeriodReopened?.closedAt === null, 'DB closedAt cleared after reopen');

  const reReopenRes = await api(token, 'POST', `/fiscal-periods/${jan.id}/reopen`);
  assert(reReopenRes.status === 400, `Re-reopening an already-open period rejected - status ${reReopenRes.status}`);

  console.log('\n--- Test 4: informational only - closing a period covering TODAY does not block new journal postings ---');
  const today = new Date();
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59);
  const currentPeriodRes = await api(token, 'POST', '/fiscal-periods', {
    name: `Current month ${suffix}`,
    startDate: monthStart.toISOString(),
    endDate: monthEnd.toISOString(),
  });
  assert(currentPeriodRes.status === 201, `Period covering today created - status ${currentPeriodRes.status}`);
  const closeCurrentRes = await api(token, 'POST', `/fiscal-periods/${currentPeriodRes.json.id}/close`);
  assert(closeCurrentRes.status === 201, `Closing the period covering today succeeds - status ${closeCurrentRes.status}`);

  const tenantWithBranch = await prisma.tenant.findUnique({
    where: { id: tenant.id },
    include: { branches: { include: { tills: true } } },
  });
  const branch = tenantWithBranch!.branches[0];
  let till = branch.tills[0];
  if (!till) till = await prisma.till.create({ data: { tenantId: tenant.id, branchId: branch.id, label: 'Test Till' } });
  const product = await prisma.product.create({
    data: { tenantId: tenant.id, name: `Fiscal Test Product ${suffix}`, sku: `FP-${suffix}`, unitPrice: 10 },
  });

  const orderRes = await api(token, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 10 }],
  });
  assert(
    orderRes.status === 201,
    `Order (which posts a journal entry dated today) still succeeds despite today's period being CLOSED - status ${orderRes.status}`,
  );

  const journalForOrder = await prisma.journalEntry.findFirst({
    where: { referenceType: 'ORDER', referenceId: orderRes.json.id },
  });
  assert(!!journalForOrder, 'JournalEntry was actually posted for the order, confirming no enforcement occurred');

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
