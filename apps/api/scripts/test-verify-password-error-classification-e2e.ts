// End-to-end test for the auth.service.ts verifyPassword() error-message
// fix - same distinction as login(): genuine bad credentials still resolve
// to `false` (callers turn that into their own "incorrect password" 400);
// a network/connectivity failure reaching Supabase now throws a 503
// ServiceUnavailableException instead of silently resolving to `false` and
// being misread as a wrong password. Covers order-void step-up
// (orders.service.ts voidOrder) and the change-password current-password
// check (auth.service.ts changePassword).
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-verify-password-error-classification-e2e.ts
import { PrismaClient } from '@prisma/client';
import * as jwt from 'jsonwebtoken';
import 'dotenv/config';
import { AuthService } from '../src/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { createClient } from '@supabase/supabase-js';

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
  console.log('=== verifyPassword() error-message classification - end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE', branches: { some: {} } },
    include: { branches: { include: { tills: true } } },
  });
  if (!tenant) throw new Error('No ACTIVE tenant with a branch found');
  const branch = tenant.branches.find((b) => b.tills.length > 0) ?? tenant.branches[0];
  let till = branch.tills[0];
  if (!till) {
    till = await prisma.till.create({
      data: { tenantId: tenant.id, branchId: branch.id, label: 'Test Till' },
    });
  }

  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');
  const adminToken = tokenFor(adminUser, tenant.id);

  const suffix = Date.now();

  // A real Manager (void is ADMIN/MANAGER-only, not CASHIER) + a real order
  // to void, so the step-up path is exercised for real - mirrors the
  // pattern already used by test-pos-manager-stepup-e2e.ts.
  const { json: managerReg } = await api(adminToken, 'POST', '/staff', {
    name: 'Verify Password Test Manager',
    email: `verifypw-manager-${suffix}@test.com`,
    role: 'MANAGER',
    branchId: branch.id,
  });
  const managerUser = await prisma.user.findUnique({ where: { id: managerReg.id } });
  const managerToken = tokenFor(managerUser!, tenant.id);

  const product = await prisma.product.create({
    data: { tenantId: tenant.id, name: `VerifyPw Test Product ${suffix}`, unitPrice: 20 },
  });
  await prisma.branchInventory.create({
    data: { tenantId: tenant.id, branchId: branch.id, productId: product.id, quantity: 10 },
  });
  const { json: order } = await api(managerToken, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 20 }],
  });

  // Section 5.2/5.3 changed Void's step-up mechanism: a MANAGER caller no
  // longer re-verifies their own password at all - they need an Admin's
  // approval instead (self-approval attempts, even with a would-be-correct
  // password, are already rejected on the role check alone - see
  // test-manager-stepup-e2e.ts for that full flow). This test only cares
  // that a genuine bad-credentials rejection still comes back as a 400 with
  // a real message, not a 503 - still exercises the same underlying
  // verifyPassword() call, just via the current contract's field shape.
  console.log('\n1. Void with a wrong admin-approval password - still a 400, not 503:');
  const wrongPw = await api(managerToken, 'POST', `/orders/${order.id}/void`, {
    adminStepUp: { email: managerUser!.email, password: 'definitely-wrong-password-999' },
  });
  assert(wrongPw.status === 400, `status is 400, not 503 (got ${wrongPw.status})`);
  assert(
    wrongPw.json?.message === 'Admin approval failed - incorrect email or password.',
    `message is exactly "Admin approval failed - incorrect email or password." (got "${wrongPw.json?.message}")`,
  );

  console.log('\n2. Change-password with the WRONG current password - still a 400, not 503:');
  const wrongCurrentPw = await api(managerToken, 'POST', '/auth/change-password', {
    currentPassword: 'definitely-wrong-password-999',
    newPassword: 'NewPassword123!',
  });
  assert(wrongCurrentPw.status === 400, `status is 400, not 503 (got ${wrongCurrentPw.status})`);
  assert(
    wrongCurrentPw.json?.message === 'Current password is incorrect',
    `message is exactly "Current password is incorrect" (got "${wrongCurrentPw.json?.message}")`,
  );

  console.log(
    '\n3. verifyPassword() itself throws 503 for a network failure, not `false` (direct unit-level check):',
  );
  // Same isolation approach as the login() test: exercise the exact
  // AuthService.verifyPassword() method directly so it uses the real
  // ServiceUnavailableException class, but swap in a dead Supabase client
  // so the network failure is genuine and reproducible without touching
  // the live server's own configuration.
  // Section 6.1 added a 3rd constructor arg (AccountingService) that
  // verifyPassword() never touches - a bare stand-in is fine here.
  const authService = new AuthService(
    new PrismaService(),
    new JwtService({ secret: 'test' }),
    {} as any,
  );
  (authService as any).supabase = createClient(
    'https://this-host-does-not-exist-12345.invalid',
    'fake-anon-key-for-classification-test-only',
  );

  let threw503 = false;
  let threwStatus: number | undefined;
  try {
    await authService.verifyPassword('irrelevant@example.com', 'irrelevant');
  } catch (e: any) {
    threw503 = e?.status === 503 || e?.getStatus?.() === 503;
    threwStatus = e?.status ?? e?.getStatus?.();
  }
  assert(threw503, `verifyPassword() throws a 503 for a network failure (got status ${threwStatus})`);

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
