// Supplementary coverage for the B1 perf fix (see polished-soaring-hellman.md
// Section B1): JwtStrategy.validate() now attaches tenant.enabledFeatures and
// tenant.trialEndsAt to req.user, and FeatureGuard/TrialGateGuard read from
// there instead of each running their own separate prisma.tenant.findUnique().
// The existing scripts/test-feature-toggles-e2e.ts (24 assertions) and
// scripts/test-trial-gate-guard-e2e.ts (21 assertions) already cover:
//   - FeatureGuard: cheques/gift-cards/loyalty/promotions, explicit true/false
//   - TrialGateGuard: accounting (class-level), products CSV import,
//     full-access tenant unaffected, trial tenant unaffected elsewhere,
//     SUPER_ADMIN short-circuit (via CSV import, the one route SUPER_ADMIN
//     can call)
// This script fills the gaps neither of those touch:
//   1. The two BlockedDuringTrial controllers with no existing e2e coverage
//      at all: customers import, suppliers import, ai-dashboard.
//   2. FeatureGuard's "key entirely absent (tenant predates the feature)
//      still defaults to enabled" rule - the existing script only ever
//      tests an explicit `false`, never an absent key, and that's the exact
//      code path this fix's `?? null` fallback touches.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-guard-dedup-b1-e2e.ts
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

function tokenFor(user: { id: string; email: string; role: string; tenantId: string | null }) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, tenantId: user.tenantId },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );
}

async function main() {
  console.log('=== B1 guard-dedup supplementary coverage ===\n');
  const suffix = Date.now();

  // ------------------------------------------------------------------
  // Part 1: the three BlockedDuringTrial controllers not covered by the
  // existing test-trial-gate-guard-e2e.ts (customers import, suppliers
  // import, ai-dashboard).
  // ------------------------------------------------------------------
  const trialTenant = await prisma.tenant.create({
    data: {
      name: `B1 Trial Test Biz ${suffix}`,
      subdomain: `b1-trial-test-${suffix}`,
      status: 'ACTIVE',
      trialEndsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });
  const trialAdmin = await prisma.user.create({
    data: {
      tenantId: trialTenant.id,
      email: `b1-trial-admin-${suffix}@example.com`,
      name: 'B1 Trial Admin',
      role: 'ADMIN',
      authId: `synthetic-b1-trial-admin-${suffix}`,
    },
  });
  const trialToken = tokenFor(trialAdmin);

  const fullTenant = await prisma.tenant.create({
    data: {
      name: `B1 Full Test Biz ${suffix}`,
      subdomain: `b1-full-test-${suffix}`,
      status: 'ACTIVE',
      approvedAt: new Date(),
    },
  });
  const fullAdmin = await prisma.user.create({
    data: {
      tenantId: fullTenant.id,
      email: `b1-full-admin-${suffix}@example.com`,
      name: 'B1 Full Admin',
      role: 'ADMIN',
      authId: `synthetic-b1-full-admin-${suffix}`,
    },
  });
  const fullToken = tokenFor(fullAdmin);

  console.log('--- 1. Customer import ---');
  const trialCustomerImport = await api(trialToken, 'POST', '/customers/import');
  assert(trialCustomerImport.status === 403, `Trial tenant blocked on customer import (got ${trialCustomerImport.status})`);
  assert(
    /customer import/i.test(trialCustomerImport.json?.message ?? '') && /full access/i.test(trialCustomerImport.json?.message ?? ''),
    `message names the feature and says full access is required (got "${trialCustomerImport.json?.message}")`,
  );
  const fullCustomerImport = await api(fullToken, 'POST', '/customers/import');
  assert(
    fullCustomerImport.status !== 403,
    `Full-access tenant NOT blocked by trial gate on customer import (got ${fullCustomerImport.status}, not 403)`,
  );

  console.log('\n--- 2. Supplier import ---');
  const trialSupplierImport = await api(trialToken, 'POST', '/suppliers/import');
  assert(trialSupplierImport.status === 403, `Trial tenant blocked on supplier import (got ${trialSupplierImport.status})`);
  assert(
    /supplier import/i.test(trialSupplierImport.json?.message ?? '') && /full access/i.test(trialSupplierImport.json?.message ?? ''),
    `message names the feature and says full access is required (got "${trialSupplierImport.json?.message}")`,
  );
  const fullSupplierImport = await api(fullToken, 'POST', '/suppliers/import');
  assert(
    fullSupplierImport.status !== 403,
    `Full-access tenant NOT blocked by trial gate on supplier import (got ${fullSupplierImport.status}, not 403)`,
  );

  console.log('\n--- 3. AI Dashboard (class-level decorator) ---');
  const trialAi = await api(trialToken, 'GET', '/ai-dashboard/insights');
  assert(trialAi.status === 403, `Trial tenant blocked on AI Dashboard (got ${trialAi.status})`);
  assert(
    /ai dashboard/i.test(trialAi.json?.message ?? '') && /full access/i.test(trialAi.json?.message ?? ''),
    `message names the feature and says full access is required (got "${trialAi.json?.message}")`,
  );
  const fullAi = await api(fullToken, 'GET', '/ai-dashboard/insights');
  // !== 403 (not === 200), same reasoning as the existing trial-gate script's CSV-import
  // check: the point here is proving TrialGateGuard doesn't fire, not exercising
  // insights.service.ts's own logic (which awaits a Redis cache read - CLAUDE.md already
  // documents intermittent Upstash connectivity as harmless, unrelated background noise
  // in this dev environment, so a downstream 500 there isn't a guard regression).
  assert(fullAi.status !== 403, `Full-access tenant NOT blocked by trial gate on AI Dashboard (got ${fullAi.status}, not 403)`);

  // ------------------------------------------------------------------
  // Part 2: FeatureGuard "key entirely absent -> defaults to enabled".
  // Fresh tenant, then overwrite enabledFeatures to omit "cheques" (not
  // false, just missing - simulating a tenant that predates the feature).
  // ------------------------------------------------------------------
  console.log('\n--- 4. FeatureGuard: enabledFeatures missing the key entirely defaults to enabled ---');
  const missingKeyTenant = await prisma.tenant.create({
    data: {
      name: `B1 Missing Key Test Biz ${suffix}`,
      subdomain: `b1-missing-key-test-${suffix}`,
      status: 'ACTIVE',
      approvedAt: new Date(),
      enabledFeatures: { loyalty: true, giftCards: true, promotions: true }, // "cheques" absent entirely
    },
  });
  const missingKeyAdmin = await prisma.user.create({
    data: {
      tenantId: missingKeyTenant.id,
      email: `b1-missing-key-admin-${suffix}@example.com`,
      name: 'B1 Missing Key Admin',
      role: 'ADMIN',
      authId: `synthetic-b1-missing-key-admin-${suffix}`,
    },
  });
  const missingKeyToken = tokenFor(missingKeyAdmin);

  const verifyStored = await prisma.tenant.findUnique({
    where: { id: missingKeyTenant.id },
    select: { enabledFeatures: true },
  });
  assert(
    !('cheques' in ((verifyStored?.enabledFeatures as Record<string, boolean>) ?? {})),
    `Fixture sanity check: stored enabledFeatures has no "cheques" key at all (got ${JSON.stringify(verifyStored?.enabledFeatures)})`,
  );

  const customerRes = await api(missingKeyToken, 'POST', '/customers', { name: `B1 Cheque Customer ${suffix}` });
  assert(customerRes.status === 201, `Customer created for cheque test - status ${customerRes.status}`);

  const chequeRes = await api(missingKeyToken, 'POST', '/cheques', {
    chequeNumber: `B1CHQ${suffix}`,
    bankName: 'Test Bank',
    amount: 100,
    relatedType: 'CUSTOMER_PAYMENT',
    issuedDate: new Date().toISOString(),
    customerId: customerRes.json?.id,
  });
  assert(
    chequeRes.status === 201,
    `Cheque creation allowed when "cheques" key is entirely absent from enabledFeatures - status ${chequeRes.status} (${JSON.stringify(chequeRes.json)})`,
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
