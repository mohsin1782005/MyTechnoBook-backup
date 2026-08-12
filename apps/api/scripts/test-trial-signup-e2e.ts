// End-to-end test for Section 6.1: self-service 30-day trial signup.
//   - signupType: 'TRIAL' skips PENDING entirely, tenant is ACTIVE
//     immediately, trialEndsAt is set (~30 days out), chart of accounts is
//     seeded (so a real sale actually works, not just that the tenant
//     record looks right), and login() returns trialEndsAt.
//   - signupType: 'FULL_ACCESS' (and omitting the field entirely, for
//     backward compat with any caller that predates this field) is
//     byte-for-byte the existing PENDING -> Super Admin approval flow,
//     unchanged - a regression check, not new behavior.
//   - POST /admin/tenants/:id/upgrade-request (the trial-gate popup's
//     minimal placeholder) - ADMIN/MANAGER can call it, CASHIER can't.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-trial-signup-e2e.ts
import { PrismaClient } from '@prisma/client';
import * as jwt from 'jsonwebtoken';
import 'dotenv/config';

const prisma = new PrismaClient();
const BASE_URL = 'http://localhost:3000';
const TEST_PASSWORD = 'TrialTest123!';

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
  console.log('=== Section 6.1: self-service trial signup - end-to-end test ===\n');

  const superAdmin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' } });
  if (!superAdmin) throw new Error('No SUPER_ADMIN user found');
  const superAdminToken = tokenFor(superAdmin as any);

  const suffix = Date.now();

  // ============================================================
  console.log('\n--- 1. signupType: TRIAL - instant ACTIVE, no approval needed ---');
  const trialEmail = `trial-${suffix}@example.com`;
  const trialReg = await api('', 'POST', '/auth/register', {
    businessName: `Trial Biz ${suffix}`,
    subdomain: `trial-${suffix}`,
    ownerName: 'Trial Owner',
    email: trialEmail,
    password: TEST_PASSWORD,
    signupType: 'TRIAL',
  });
  assert(trialReg.status === 201, `Registered - status ${trialReg.status}`);
  assert(
    /trial has started/i.test(trialReg.json?.message ?? ''),
    `message reflects instant trial start (got "${trialReg.json?.message}")`,
  );
  const trialTenantId = trialReg.json.tenantId;

  const trialTenantRow = await prisma.tenant.findUnique({ where: { id: trialTenantId } });
  assert(trialTenantRow?.status === 'ACTIVE', `tenant is ACTIVE immediately (got ${trialTenantRow?.status})`);
  assert(!!trialTenantRow?.trialEndsAt, 'trialEndsAt is set');
  if (trialTenantRow?.trialEndsAt) {
    const daysOut = (trialTenantRow.trialEndsAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    assert(daysOut > 29 && daysOut < 31, `trialEndsAt is ~30 days out (got ${daysOut.toFixed(2)} days)`);
  }
  assert(trialTenantRow?.approvedAt === null, 'approvedAt stays null - nobody approved this, it auto-started');

  console.log('\n2. Trial tenant can log in immediately (no PENDING block):');
  const trialLogin = await api('', 'POST', '/auth/login', { email: trialEmail, password: TEST_PASSWORD });
  assert(trialLogin.status === 201 || trialLogin.status === 200, `login succeeds immediately (got ${trialLogin.status})`);
  assert(!!trialLogin.json?.user?.trialEndsAt, 'login response includes trialEndsAt');
  const trialAdminToken = trialLogin.json?.accessToken;

  console.log('\n3. Chart of accounts was actually seeded - a real sale works, not just that the tenant record looks right:');
  const branch = await prisma.branch.create({ data: { tenantId: trialTenantId, name: 'Main Branch' } });
  const till = await prisma.till.create({ data: { tenantId: trialTenantId, branchId: branch.id, label: 'Till 1' } });
  const product = await prisma.product.create({
    data: { tenantId: trialTenantId, name: `Trial Product ${suffix}`, unitPrice: 25 },
  });
  await prisma.branchInventory.create({
    data: { tenantId: trialTenantId, branchId: branch.id, productId: product.id, quantity: 10 },
  });
  const saleRes = await api(trialAdminToken, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 25 }],
  });
  assert(
    saleRes.status === 201 || saleRes.status === 200,
    `a real sale succeeds - proves the chart of accounts exists (got ${saleRes.status}: ${JSON.stringify(saleRes.json)})`,
  );

  // ============================================================
  console.log('\n--- 4. signupType: FULL_ACCESS - unchanged PENDING -> approval flow ---');
  const fullEmail = `full-${suffix}@example.com`;
  const fullReg = await api('', 'POST', '/auth/register', {
    businessName: `Full Access Biz ${suffix}`,
    subdomain: `full-${suffix}`,
    ownerName: 'Full Access Owner',
    email: fullEmail,
    password: TEST_PASSWORD,
    signupType: 'FULL_ACCESS',
  });
  assert(fullReg.status === 201, `Registered - status ${fullReg.status}`);
  assert(
    /pending approval/i.test(fullReg.json?.message ?? ''),
    `message unchanged - still "pending approval" (got "${fullReg.json?.message}")`,
  );
  const fullTenantId = fullReg.json.tenantId;
  const fullTenantRow = await prisma.tenant.findUnique({ where: { id: fullTenantId } });
  assert(fullTenantRow?.status === 'PENDING', `tenant is PENDING, not ACTIVE (got ${fullTenantRow?.status})`);
  assert(fullTenantRow?.trialEndsAt === null, 'trialEndsAt stays null for a full-access signup');

  console.log('\n5. Full-access tenant CANNOT log in until approved (unchanged blocking behavior):');
  const blockedLogin = await api('', 'POST', '/auth/login', { email: fullEmail, password: TEST_PASSWORD });
  // login() itself always succeeds and issues a token - it's the frontend/guards that
  // block PENDING, per existing documented behavior. Confirm tenantStatus reflects it.
  assert(
    blockedLogin.json?.user?.tenantStatus === 'PENDING',
    `login response shows tenantStatus PENDING (got ${blockedLogin.json?.user?.tenantStatus})`,
  );
  const fullAdminToken = blockedLogin.json?.accessToken;
  const blockedAction = await api(fullAdminToken, 'GET', '/orders');
  assert(blockedAction.status === 403, `a real request is blocked by TenantStatusGuard (got ${blockedAction.status})`);

  console.log('\n6. Approving it now works exactly as before:');
  const approveRes = await api(superAdminToken, 'PATCH', `/admin/tenants/${fullTenantId}/approve`);
  assert(approveRes.status === 200, `approve succeeds (got ${approveRes.status})`);
  const approvedRow = await prisma.tenant.findUnique({ where: { id: fullTenantId } });
  assert(approvedRow?.status === 'ACTIVE', `tenant is ACTIVE after approval (got ${approvedRow?.status})`);
  assert(!!approvedRow?.approvedAt, 'approvedAt is set - a human approved this one');

  // ============================================================
  console.log('\n--- 7. signupType omitted entirely defaults to FULL_ACCESS (backward compat) ---');
  const legacyEmail = `legacy-${suffix}@example.com`;
  const legacyReg = await api('', 'POST', '/auth/register', {
    businessName: `Legacy Caller Biz ${suffix}`,
    subdomain: `legacy-${suffix}`,
    ownerName: 'Legacy Owner',
    email: legacyEmail,
    password: TEST_PASSWORD,
    // no signupType at all - simulates any caller written before this field existed
  });
  assert(legacyReg.status === 201, `Registered - status ${legacyReg.status}`);
  const legacyTenantRow = await prisma.tenant.findUnique({ where: { id: legacyReg.json.tenantId } });
  assert(legacyTenantRow?.status === 'PENDING', `defaults to PENDING, exactly today's old behavior (got ${legacyTenantRow?.status})`);

  // ============================================================
  console.log('\n--- 8. POST /admin/tenants/:id/upgrade-request (trial-gate popup placeholder) ---');
  const { json: managerReg } = await api(trialAdminToken, 'POST', '/staff', {
    name: 'Trial Test Manager',
    email: `trial-manager-${suffix}@example.com`,
    role: 'MANAGER',
    branchId: branch.id,
  });
  const { json: cashierReg } = await api(trialAdminToken, 'POST', '/staff', {
    name: 'Trial Test Cashier',
    email: `trial-cashier-${suffix}@example.com`,
    role: 'CASHIER',
    branchId: branch.id,
  });
  const managerToken = tokenFor({ id: managerReg.id, email: managerReg.email, role: 'MANAGER', tenantId: trialTenantId });
  const cashierToken = tokenFor({ id: cashierReg.id, email: cashierReg.email, role: 'CASHIER', tenantId: trialTenantId });

  const beforeRequest = await prisma.tenant.findUnique({ where: { id: trialTenantId } });
  assert(beforeRequest?.upgradeRequestedAt === null, 'upgradeRequestedAt starts null');

  const adminRequest = await api(trialAdminToken, 'POST', `/admin/tenants/${trialTenantId}/upgrade-request`, {});
  assert(adminRequest.status === 201 || adminRequest.status === 200, `ADMIN can request an upgrade (got ${adminRequest.status})`);
  const afterAdminRequest = await prisma.tenant.findUnique({ where: { id: trialTenantId } });
  assert(!!afterAdminRequest?.upgradeRequestedAt, 'upgradeRequestedAt is now set');

  const managerRequest = await api(managerToken, 'POST', `/admin/tenants/${trialTenantId}/upgrade-request`, {});
  assert(managerRequest.status === 201 || managerRequest.status === 200, `MANAGER can also request an upgrade (got ${managerRequest.status})`);

  const cashierRequest = await api(cashierToken, 'POST', `/admin/tenants/${trialTenantId}/upgrade-request`, {});
  assert(cashierRequest.status === 403, `CASHIER cannot (got ${cashierRequest.status})`);

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
