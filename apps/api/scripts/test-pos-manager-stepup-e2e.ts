// End-to-end test for Section 1.4: manager/admin step-up for CASHIER-
// initiated credit sales, gift card redemption, and loyalty point redemption.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-pos-manager-stepup-e2e.ts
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
  console.log('=== POS manager step-up (Section 1.4) end-to-end test ===\n');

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

  // A real Manager and Cashier, since verifyPassword re-authenticates
  // against Supabase directly - a synthetic JWT alone isn't enough here,
  // this genuinely needs a real account with a known password.
  const managerEmail = `stepup-manager-${suffix}@test.com`;
  const managerPassword = 'ManagerPass123';
  const cashierEmail = `stepup-cashier-${suffix}@test.com`;
  const cashierPassword = 'CashierPass123';

  const { json: managerReg } = await api(adminToken, 'POST', '/staff', {
    name: 'Test Manager',
    email: managerEmail,
    role: 'MANAGER',
    branchId: branch.id,
  });
  const { json: cashierReg } = await api(adminToken, 'POST', '/staff', {
    name: 'Test Cashier',
    email: cashierEmail,
    role: 'CASHIER',
    branchId: branch.id,
  });
  // /staff issues a temp password via the response, not a fixed one we control -
  // set known passwords directly via Supabase admin so this test is deterministic.
  const { createClient } = await import('@supabase/supabase-js');
  const supabase = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_KEY!,
  );
  const managerUser = await prisma.user.findUnique({ where: { id: managerReg.id } });
  const cashierUser = await prisma.user.findUnique({ where: { id: cashierReg.id } });
  await supabase.auth.admin.updateUserById(managerUser!.authId, { password: managerPassword });
  await supabase.auth.admin.updateUserById(cashierUser!.authId, { password: cashierPassword });

  const cashierToken = tokenFor(cashierUser!, tenant.id);

  const product = await prisma.product.create({
    data: { tenantId: tenant.id, name: `Stepup Test Product ${suffix}`, unitPrice: 50 },
  });
  await prisma.branchInventory.create({
    data: { tenantId: tenant.id, branchId: branch.id, productId: product.id, quantity: 100 },
  });
  const customer = await prisma.customer.create({
    data: { tenantId: tenant.id, name: `Stepup Test Customer ${suffix}`, creditLimit: 1000 },
  });

  function orderBody(extra: Record<string, any> = {}) {
    return {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CREDIT',
      items: [{ productId: product.id, quantity: 1, unitPrice: 50 }],
      customerId: customer.id,
      ...extra,
    };
  }

  console.log('\n1. Cashier attempts a CREDIT sale with no step-up:');
  const noStepUp = await api(cashierToken, 'POST', '/orders', orderBody());
  assert(noStepUp.status === 400, `rejected with 400 (got ${noStepUp.status})`);
  assert(
    /manager approval/i.test(noStepUp.json?.message ?? ''),
    'error message mentions manager approval',
  );

  console.log('\n2. Cashier attempts a CREDIT sale with wrong manager password:');
  const wrongPw = await api(
    cashierToken,
    'POST',
    '/orders',
    orderBody({ managerStepUp: { email: managerEmail, password: 'wrongpassword' } }),
  );
  assert(wrongPw.status === 400, `rejected with 400 (got ${wrongPw.status})`);

  console.log('\n3. Cashier attempts a CREDIT sale approved by the Cashier\'s own credentials:');
  const selfApprove = await api(
    cashierToken,
    'POST',
    '/orders',
    orderBody({ managerStepUp: { email: cashierEmail, password: cashierPassword } }),
  );
  assert(selfApprove.status === 400, `rejected with 400 - a cashier can't approve their own sale (got ${selfApprove.status})`);

  console.log('\n4. Cashier attempts a CREDIT sale with valid manager approval:');
  const approved = await api(
    cashierToken,
    'POST',
    '/orders',
    orderBody({ managerStepUp: { email: managerEmail, password: managerPassword } }),
  );
  assert(approved.status === 201 || approved.status === 200, `order created (got ${approved.status}: ${JSON.stringify(approved.json)})`);

  console.log('\n5. Cashier completes a plain CASH sale with no step-up needed:');
  const cashSale = await api(cashierToken, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 50 }],
  });
  assert(cashSale.status === 201 || cashSale.status === 200, `cash sale needs no step-up (got ${cashSale.status})`);

  console.log('\n6. Manager completes a CREDIT sale directly - no step-up required for themselves:');
  const managerToken = tokenFor(managerUser!, tenant.id);
  const managerCredit = await api(managerToken, 'POST', '/orders', orderBody());
  assert(
    managerCredit.status === 201 || managerCredit.status === 200,
    `manager's own credit sale needs no step-up (got ${managerCredit.status}: ${JSON.stringify(managerCredit.json)})`,
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
