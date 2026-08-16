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

  // Period-locking build (Tier 2/3 #3): hardened from a plain
  // findFirst({status:'ACTIVE'}) - after a long session's worth of e2e
  // runs the dev DB now has 80+ tenants, many of them branch-less
  // trial/lifecycle fixtures from unrelated test scripts, and an
  // unordered findFirst was landing on one of those often enough to crash
  // Test 4 below (which needs a real branch/till). Same
  // oldest-full-access-ACTIVE-tenant pattern already proven reliable by
  // tonight's other new scripts.
  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE', trialEndsAt: null },
    orderBy: { createdAt: 'asc' },
  });
  if (!tenant) throw new Error('No full-access ACTIVE tenant found to test against.');
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');
  const branch = await prisma.branch.findFirst({ where: { tenantId: tenant.id } });
  if (!branch) throw new Error('Tenant is missing a branch fixture.');
  const till = await prisma.till.findFirst({ where: { branchId: branch.id } });
  if (!till) throw new Error('Branch has no till fixture.');

  const token = jwt.sign(
    { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );

  const suffix = Date.now();
  // Pre-existing test bug, fixed while rewriting this test: these three
  // months were hardcoded to a fixed 2026-01/02/03 range, so re-running
  // this script a second time against the same tenant always collided
  // with the still-OPEN periods the previous run left behind (Test 3
  // deliberately ends with them reopened, not deleted) - "Overlapping
  // period rejected" (correct behavior) was firing on the very first,
  // supposedly-fresh January period. Picked from a wide, distant-future
  // range so repeat runs essentially never collide, same principle as the
  // ${suffix}-based names already used for uniqueness elsewhere.
  const testYear = 2100 + (suffix % 500);

  console.log('--- Test 1: create + overlap rejection ---');
  const janRes = await api(token, 'POST', '/fiscal-periods', {
    name: `January ${suffix}`,
    startDate: `${testYear}-01-01T00:00:00.000Z`,
    endDate: `${testYear}-01-31T23:59:59.000Z`,
  });
  assert(janRes.status === 201, `January period created - status ${janRes.status}`);
  const jan = janRes.json;

  const dbPeriod = await prisma.fiscalPeriod.findUnique({ where: { id: jan.id } });
  assert(dbPeriod?.isClosed === false, `DB isClosed false by default (got ${dbPeriod?.isClosed})`);

  const overlapRes = await api(token, 'POST', '/fiscal-periods', {
    name: `Overlapping ${suffix}`,
    startDate: `${testYear}-01-15T00:00:00.000Z`,
    endDate: `${testYear}-02-15T00:00:00.000Z`,
  });
  assert(overlapRes.status === 400, `Overlapping period rejected - status ${overlapRes.status}`);

  const invalidRangeRes = await api(token, 'POST', '/fiscal-periods', {
    name: `Invalid range ${suffix}`,
    startDate: `${testYear}-03-01T00:00:00.000Z`,
    endDate: `${testYear}-02-01T00:00:00.000Z`,
  });
  assert(invalidRangeRes.status === 400, `startDate after endDate rejected - status ${invalidRangeRes.status}`);

  const febRes = await api(token, 'POST', '/fiscal-periods', {
    name: `February ${suffix}`,
    startDate: `${testYear}-02-01T00:00:00.000Z`,
    endDate: `${testYear}-02-28T23:59:59.000Z`,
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

  // Period-locking build (Tier 2/3 #3): this test previously asserted the
  // OLD "informational only" behavior (closing a period never blocked
  // anything) - that's exactly what this build deliberately changed, so
  // the test is rewritten to assert the NEW real enforcement instead:
  // closing the period covering today blocks a new order dated today,
  // and reopening it un-blocks the same order. This is the one place in
  // the whole suite that actually exercises the enforcement end-to-end.
  console.log('\n--- Test 4: closing the period covering TODAY blocks a new order dated today ---');
  const today = new Date();
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59);
  // Unlike Test 1's periods (now year-randomized above), "the period
  // covering today" is inherently pinned to real wall-clock time and
  // WILL collide with itself on a second same-day run against this same
  // tenant - a leftover from an earlier run today would still be sitting
  // there (open or closed) covering this exact range. Test-only cleanup,
  // not application code: this is standing in for what a real re-run
  // needs, since the app itself correctly has no "delete a fiscal period"
  // endpoint at all (closed/reopened, never removed).
  await prisma.fiscalPeriod.deleteMany({
    where: { tenantId: tenant.id, startDate: monthStart, endDate: monthEnd },
  });
  const currentPeriodRes = await api(token, 'POST', '/fiscal-periods', {
    name: `Current month ${suffix}`,
    startDate: monthStart.toISOString(),
    endDate: monthEnd.toISOString(),
  });
  assert(currentPeriodRes.status === 201, `Period covering today created - status ${currentPeriodRes.status}`);
  const closeCurrentRes = await api(token, 'POST', `/fiscal-periods/${currentPeriodRes.json.id}/close`);
  assert(closeCurrentRes.status === 201, `Closing the period covering today succeeds - status ${closeCurrentRes.status}`);

  // Pre-existing test bug, fixed while rewriting this test: a raw
  // prisma.product.create() here left the product with zero stock at this
  // branch (no BranchInventory row), so the order below always failed
  // with "insufficient stock" regardless of period locking - masking
  // whatever this test was actually trying to prove. Created through the
  // real API with an initial quantity instead, same as every other
  // script's product fixture.
  const productRes = await api(token, 'POST', '/products', {
    name: `Fiscal Test Product ${suffix}`,
    unitPrice: 10,
    branchId: branch.id,
    quantity: 10,
  });
  assert(productRes.status === 201, `Test product created with stock - status ${productRes.status}`);
  const product = productRes.json;

  const blockedOrderRes = await api(token, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 10 }],
  });
  assert(
    blockedOrderRes.status === 400,
    `Order dated today is REJECTED while today's period is closed - status ${blockedOrderRes.status}`,
  );
  assert(
    /closed fiscal period/i.test(blockedOrderRes.json?.message ?? ''),
    `rejection message names the closed period (got: "${blockedOrderRes.json?.message}")`,
  );

  const noStockMovement = await prisma.inventoryMovement.findFirst({
    where: { tenantId: tenant.id, productId: product.id, movementType: 'SALE' },
  });
  assert(
    !noStockMovement,
    'no InventoryMovement was left behind - the whole order transaction rolled back, not just the journal entry',
  );

  const reopenCurrentRes = await api(token, 'POST', `/fiscal-periods/${currentPeriodRes.json.id}/reopen`);
  assert(reopenCurrentRes.status === 201, `Reopening the period succeeds - status ${reopenCurrentRes.status}`);

  const unblockedOrderRes = await api(token, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 10 }],
  });
  assert(
    unblockedOrderRes.status === 201,
    `The SAME order succeeds once the period is reopened - status ${unblockedOrderRes.status}`,
  );

  const journalForOrder = await prisma.journalEntry.findFirst({
    where: { referenceType: 'ORDER', referenceId: unblockedOrderRes.json.id },
  });
  assert(!!journalForOrder, 'JournalEntry was actually posted for the unblocked order');

  // Left OPEN deliberately (already reopened above) - this tenant is
  // shared by nearly every other e2e script tonight, all of which create
  // orders freely. Leaving today's period closed here would silently
  // break every one of them for the rest of the day, which is exactly
  // the real-world footgun the Fiscal Periods screen's new close
  // confirmation modal warns about.

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
