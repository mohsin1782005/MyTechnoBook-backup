// End-to-end test for Section 6.6/6.7/6.8: GET /admin/tenants now surfaces
// subscriptionEnd (drives the All Businesses "Paid"/"Expiring" badge), and
// grantAccess() correctly handles a renewal requested BEFORE the current
// period lapses (not just the after-lapse renewal already covered by
// test-demo-businesses-lifecycle-e2e.ts). The countdown math itself
// (lib/expiry.ts) and the banner/badge rendering are frontend-only and
// verified separately via a compiled-bundle check, not here.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-subscription-badge-and-renewal-e2e.ts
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
    { sub: user.id, email: user.email, role: user.role, tenantId: user.tenantId },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );
}

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}

async function main() {
  console.log('=== Section 6.6/6.7/6.8: subscription badge + early renewal - end-to-end test ===\n');

  const suffix = Date.now();
  const superAdmin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' } });
  if (!superAdmin) throw new Error('No SUPER_ADMIN user found');
  const superAdminToken = tokenFor(superAdmin as any);

  // --- Setup: a granted (paid) tenant and an ungranted control tenant ---
  const start = new Date();
  const end = new Date();
  end.setMonth(end.getMonth() + 6);
  const paidTenant = await prisma.tenant.create({
    data: {
      name: `Badge Renewal Paid Biz ${suffix}`,
      subdomain: `badge-renewal-paid-${suffix}`,
      status: 'ACTIVE',
      subscriptionStart: start,
      subscriptionEnd: end,
    },
  });
  const controlTenant = await prisma.tenant.create({
    data: {
      name: `Badge Renewal Control Biz ${suffix}`,
      subdomain: `badge-renewal-control-${suffix}`,
      status: 'ACTIVE',
      approvedAt: new Date(),
    },
  });

  // ============================================================
  console.log('\n--- 1. GET /admin/tenants surfaces subscriptionEnd ---');
  const allList = await api(superAdminToken, 'GET', '/admin/tenants');
  assert(allList.status === 200, `list loads (got ${allList.status})`);
  const paidRow = (allList.json ?? []).find((t: any) => t.id === paidTenant.id);
  const controlRow = (allList.json ?? []).find((t: any) => t.id === controlTenant.id);
  assert(!!paidRow, 'paid tenant appears in the list');
  assert(!!paidRow?.subscriptionEnd, 'paid tenant row carries a subscriptionEnd');
  assert(
    new Date(paidRow.subscriptionEnd).toISOString().slice(0, 10) === iso(end),
    `subscriptionEnd matches what was granted (got ${paidRow?.subscriptionEnd})`,
  );
  assert(!!controlRow, 'control tenant appears in the list too');
  assert(
    controlRow?.subscriptionEnd === null,
    `control tenant (never granted) has null subscriptionEnd (got ${controlRow?.subscriptionEnd})`,
  );

  // ============================================================
  console.log('\n--- 2. Renewing BEFORE the current period lapses (still ACTIVE, not expired) ---');
  const newEnd = new Date();
  newEnd.setMonth(newEnd.getMonth() + 12);
  const earlyRenewal = await api(
    superAdminToken,
    'PATCH',
    `/admin/tenants/${paidTenant.id}/grant-access`,
    { subscriptionStart: iso(end), subscriptionEnd: iso(newEnd) },
  );
  assert(earlyRenewal.status === 200, `early renewal succeeds (got ${earlyRenewal.status})`);
  assert(
    earlyRenewal.json?.status === 'ACTIVE',
    `tenant stays ACTIVE - was never lapsed (got ${earlyRenewal.json?.status})`,
  );
  assert(
    new Date(earlyRenewal.json?.subscriptionEnd).toISOString().slice(0, 10) === iso(newEnd),
    `subscriptionEnd extended to the new date (got ${earlyRenewal.json?.subscriptionEnd})`,
  );

  const refreshedList = await api(superAdminToken, 'GET', '/admin/tenants');
  const refreshedRow = (refreshedList.json ?? []).find((t: any) => t.id === paidTenant.id);
  assert(
    new Date(refreshedRow?.subscriptionEnd).toISOString().slice(0, 10) === iso(newEnd),
    'the extended date is reflected back on the next list read',
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
