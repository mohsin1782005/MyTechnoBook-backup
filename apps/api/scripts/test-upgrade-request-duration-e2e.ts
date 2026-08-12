// End-to-end test for Section 6.4: the "Request Upgrade" duration picker.
// Confirms a valid months value (6/12/24) is stored, an unrecognized value
// is discarded rather than stored verbatim, and the timestamp is stamped.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-upgrade-request-duration-e2e.ts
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
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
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
    '=== Section 6.4: upgrade-request duration picker - end-to-end test ===\n',
  );

  const suffix = Date.now();
  const tenant = await prisma.tenant.create({
    data: {
      name: `Upgrade Duration Test Biz ${suffix}`,
      subdomain: `upgrade-duration-${suffix}`,
      status: 'ACTIVE',
      trialEndsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });
  const admin = await prisma.user.create({
    data: {
      tenantId: tenant.id,
      email: `upgrade-duration-admin-${suffix}@example.com`,
      name: 'Upgrade Duration Admin',
      role: 'ADMIN',
      authId: `synthetic-upgrade-duration-admin-${suffix}`,
    },
  });
  const adminToken = tokenFor(admin);

  console.log('\n--- 1. A valid duration (12 months) is stored ---');
  const request1 = await api(
    adminToken,
    'POST',
    `/admin/tenants/${tenant.id}/upgrade-request`,
    { months: 12 },
  );
  assert(
    request1.status === 201 || request1.status === 200,
    `request submitted (got ${request1.status})`,
  );
  assert(
    request1.json?.requestedAccessMonths === 12,
    `requestedAccessMonths stored as 12 (got ${request1.json?.requestedAccessMonths})`,
  );
  assert(!!request1.json?.upgradeRequestedAt, 'upgradeRequestedAt was stamped');

  console.log(
    '\n--- 2. Each of the other allowed values (6, 24) is stored too ---',
  );
  for (const months of [6, 24]) {
    const r = await api(
      adminToken,
      'POST',
      `/admin/tenants/${tenant.id}/upgrade-request`,
      {
        months,
      },
    );
    assert(
      r.json?.requestedAccessMonths === months,
      `${months} months stored correctly (got ${r.json?.requestedAccessMonths})`,
    );
  }

  console.log(
    '\n--- 3. An unrecognized months value is discarded, not stored verbatim ---',
  );
  const requestBad = await api(
    adminToken,
    'POST',
    `/admin/tenants/${tenant.id}/upgrade-request`,
    { months: 999 },
  );
  assert(
    requestBad.status === 201 || requestBad.status === 200,
    `request still succeeds even with a bad value (got ${requestBad.status})`,
  );
  assert(
    requestBad.json?.requestedAccessMonths === null,
    `999 is discarded, not stored (got ${requestBad.json?.requestedAccessMonths})`,
  );
  assert(
    !!requestBad.json?.upgradeRequestedAt,
    'the timestamp is still updated even when months is discarded',
  );

  console.log(
    '\n--- 4. Omitting months entirely also stores null (backward compatible) ---',
  );
  const requestNone = await api(
    adminToken,
    'POST',
    `/admin/tenants/${tenant.id}/upgrade-request`,
    {},
  );
  assert(
    requestNone.json?.requestedAccessMonths === null,
    `no months given -> null (got ${requestNone.json?.requestedAccessMonths})`,
  );

  console.log('\n--- 5. MANAGER can also submit a request, CASHIER cannot ---');
  // MANAGER/CASHIER accounts require a branch assignment before they can do
  // anything (existing guard behavior, unrelated to this feature) - a real
  // invite always assigns one; this test has to do the same.
  const branch = await prisma.branch.create({
    data: { tenantId: tenant.id, name: `Upgrade Duration Branch ${suffix}` },
  });
  const manager = await prisma.user.create({
    data: {
      tenantId: tenant.id,
      branchId: branch.id,
      email: `upgrade-duration-manager-${suffix}@example.com`,
      name: 'Upgrade Duration Manager',
      role: 'MANAGER',
      authId: `synthetic-upgrade-duration-manager-${suffix}`,
    },
  });
  const cashier = await prisma.user.create({
    data: {
      tenantId: tenant.id,
      branchId: branch.id,
      email: `upgrade-duration-cashier-${suffix}@example.com`,
      name: 'Upgrade Duration Cashier',
      role: 'CASHIER',
      authId: `synthetic-upgrade-duration-cashier-${suffix}`,
    },
  });
  const managerRequest = await api(
    tokenFor(manager),
    'POST',
    `/admin/tenants/${tenant.id}/upgrade-request`,
    { months: 6 },
  );
  assert(
    managerRequest.status === 201 || managerRequest.status === 200,
    `MANAGER can request an upgrade (got ${managerRequest.status})`,
  );
  const cashierRequest = await api(
    tokenFor(cashier),
    'POST',
    `/admin/tenants/${tenant.id}/upgrade-request`,
    { months: 6 },
  );
  assert(
    cashierRequest.status === 403,
    `CASHIER cannot (got ${cashierRequest.status})`,
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
