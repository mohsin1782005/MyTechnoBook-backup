// End-to-end test for Section 6.2: real backend enforcement on Accounting
// and CSV Import for trial tenants - closes the gap where Section 6.1 only
// built a frontend popup, trivially bypassable by calling the API
// directly. Confirms:
//   1. A trial tenant is rejected (403, clear upgrade message) on
//      Accounting (multiple routes, proving the class-level decorator
//      covers the whole controller) and CSV import.
//   2. A full-access/paid tenant (trialEndsAt null) is completely
//      unaffected on the exact same routes.
//   3. The trial tenant's ADMIN is NOT blocked from unrelated actions
//      elsewhere (orders, staff) - this only gates the two named features.
//   4. SUPER_ADMIN (no tenant of their own) is never caught by this check.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-trial-gate-guard-e2e.ts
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

async function api(token: string, method: string, path: string) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

function tokenFor(user: {
  id: string;
  email: string;
  role: string;
  tenantId: string | null;
}) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId,
    },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );
}

async function main() {
  console.log(
    '=== Section 6.2: real backend trial-gate enforcement - end-to-end test ===\n',
  );

  // A trial tenant already exists from Section 6.1's own test run pattern -
  // create a fresh one here directly rather than depending on another
  // script having run first.
  const suffix = Date.now();
  const trialTenant = await prisma.tenant.create({
    data: {
      name: `Trial Gate Test Biz ${suffix}`,
      subdomain: `trial-gate-test-${suffix}`,
      status: 'ACTIVE',
      trialEndsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });
  const trialAdmin = await prisma.user.create({
    data: {
      tenantId: trialTenant.id,
      email: `trial-gate-admin-${suffix}@example.com`,
      name: 'Trial Gate Admin',
      role: 'ADMIN',
      authId: `synthetic-trial-gate-admin-${suffix}`,
    },
  });
  const trialAdminToken = tokenFor(trialAdmin);

  const fullTenant = await prisma.tenant.create({
    data: {
      name: `Full Access Gate Test Biz ${suffix}`,
      subdomain: `full-gate-test-${suffix}`,
      status: 'ACTIVE',
      approvedAt: new Date(),
    },
  });
  const fullAdmin = await prisma.user.create({
    data: {
      tenantId: fullTenant.id,
      email: `full-gate-admin-${suffix}@example.com`,
      name: 'Full Gate Admin',
      role: 'ADMIN',
      authId: `synthetic-full-gate-admin-${suffix}`,
    },
  });
  const fullAdminToken = tokenFor(fullAdmin);

  const superAdmin = await prisma.user.findFirst({
    where: { role: 'SUPER_ADMIN' },
  });
  if (!superAdmin) throw new Error('No SUPER_ADMIN user found');
  const superAdminToken = tokenFor(superAdmin);

  // ============================================================
  console.log(
    '\n--- 1. Trial tenant is rejected on Accounting (multiple routes) ---',
  );
  const accountingRoutes = [
    '/accounting/chart-of-accounts',
    '/accounting/journal-entries',
    '/accounting/trial-balance',
    '/accounting/income-statement',
    '/accounting/balance-sheet',
    '/accounting/cash-flow',
  ];
  for (const route of accountingRoutes) {
    const res = await api(trialAdminToken, 'GET', route);
    assert(
      res.status === 403,
      `${route} rejected with 403 (got ${res.status})`,
    );
  }
  const trialCorrection = await api(
    trialAdminToken,
    'POST',
    '/accounting/journal-entries/correction',
  );
  assert(
    trialCorrection.status === 403,
    `POST journal-entries/correction rejected with 403 (got ${trialCorrection.status})`,
  );
  assert(
    /full access/i.test(trialCorrection.json?.message ?? '') &&
      /upgrade/i.test(trialCorrection.json?.message ?? ''),
    `message clearly indicates upgrade is required (got "${trialCorrection.json?.message}")`,
  );

  console.log(
    '\n--- 2. Trial tenant is rejected on CSV import (route mapped, checked without a real file) ---',
  );
  const trialImport = await api(trialAdminToken, 'POST', '/products/import');
  // No file attached - if the gate weren't blocking first, this would 400 on
  // a missing file instead. 403 proves the gate fires before that.
  assert(
    trialImport.status === 403,
    `CSV import rejected with 403 before even reaching file validation (got ${trialImport.status})`,
  );
  assert(
    /csv import/i.test(trialImport.json?.message ?? '') &&
      /full access/i.test(trialImport.json?.message ?? ''),
    `message names the feature and says full access is required (got "${trialImport.json?.message}")`,
  );

  // ============================================================
  console.log(
    '\n--- 3. Full-access tenant is completely unaffected on the exact same routes ---',
  );
  for (const route of accountingRoutes) {
    const res = await api(fullAdminToken, 'GET', route);
    assert(
      res.status === 200,
      `${route} succeeds normally (got ${res.status})`,
    );
  }
  // CSV import: prove the gate itself doesn't fire by confirming we reach
  // the *next* real validation step (missing file -> 400/500 from multer/
  // the handler, not the trial-gate's 403).
  const fullImport = await api(fullAdminToken, 'POST', '/products/import');
  assert(
    fullImport.status !== 403,
    `CSV import is not blocked by the trial gate (got ${fullImport.status}, not 403)`,
  );

  // ============================================================
  console.log(
    "\n--- 4. Trial tenant's ADMIN is unaffected everywhere else (only these two features are gated) ---",
  );
  const trialOrders = await api(trialAdminToken, 'GET', '/orders');
  assert(
    trialOrders.status === 200,
    `GET /orders still works for a trial tenant (got ${trialOrders.status})`,
  );
  const trialStaff = await api(trialAdminToken, 'GET', '/staff');
  assert(
    trialStaff.status === 200,
    `GET /staff still works for a trial tenant (got ${trialStaff.status})`,
  );
  const trialCustomers = await api(trialAdminToken, 'GET', '/customers');
  assert(
    trialCustomers.status === 200,
    `GET /customers still works for a trial tenant (got ${trialCustomers.status})`,
  );

  // ============================================================
  console.log(
    '\n--- 5. SUPER_ADMIN (no tenant of their own) is never caught by this check ---',
  );
  // SUPER_ADMIN can't call the Accounting routes at all (@Roles excludes
  // them) - the meaningful check is CSV import, which they can call.
  const superAdminImport = await api(
    superAdminToken,
    'POST',
    '/products/import',
  );
  assert(
    superAdminImport.status !== 403,
    `SUPER_ADMIN's CSV import call is not blocked by the trial gate (got ${superAdminImport.status}, not 403)`,
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
