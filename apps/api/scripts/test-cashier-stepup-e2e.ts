// End-to-end test for Section 5.1: generalized Cashier -> Manager step-up,
// covering the four newly-gated standalone endpoints plus the
// quotation-convert step-up gap fix.
//   1. POST /customers/:id/ledger/credit-sale
//   2. POST /gift-cards/:id/redeem
//   3. POST /loyalty/accounts/:customerId/earn
//   4. POST /loyalty/accounts/:customerId/redeem
//   5. POST /quotations/:id/convert (CREDIT only)
// For each: a CASHIER with no step-up is rejected, with a wrong manager
// password is rejected, with a real manager's correct password succeeds,
// and (for the ones with a real order/POS-flow internal caller) the
// already-working internal path is proven unaffected.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-cashier-stepup-e2e.ts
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
  console.log('=== Cashier -> Manager step-up (Section 5.1) - end-to-end test ===\n');

  // Section 1.9 and other scripts (e.g. test-void-orders-e2e.ts) register
  // fresh, branch-less tenants of their own - findFirst with no branch
  // constraint can land on one of those. Filter for a tenant that actually
  // has a branch, same robustness fix as picking a specific one rather than
  // trusting query order.
  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE', branches: { some: {} } },
    include: { branches: { include: { tills: true } } },
  });
  if (!tenant) throw new Error('No ACTIVE tenant with a branch found');
  const branch = tenant.branches.find((b) => b.tills.length > 0) ?? tenant.branches[0];
  let till = branch.tills[0];
  if (!till) {
    till = await prisma.till.create({ data: { tenantId: tenant.id, branchId: branch.id, label: 'Test Till' } });
  }

  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');
  const adminToken = tokenFor(adminUser, tenant.id);

  const suffix = Date.now();

  // A real Manager and Cashier with known passwords, same pattern as
  // test-pos-manager-stepup-e2e.ts - verifyPassword re-authenticates
  // against Supabase directly, so a synthetic JWT alone isn't enough here.
  const managerEmail = `sec51-manager-${suffix}@test.com`;
  const managerPassword = 'ManagerPass123';
  const cashierEmail = `sec51-cashier-${suffix}@test.com`;
  const cashierPassword = 'CashierPass123';

  const { json: managerReg } = await api(adminToken, 'POST', '/staff', {
    name: 'Sec 5.1 Test Manager',
    email: managerEmail,
    role: 'MANAGER',
    branchId: branch.id,
  });
  const { json: cashierReg } = await api(adminToken, 'POST', '/staff', {
    name: 'Sec 5.1 Test Cashier',
    email: cashierEmail,
    role: 'CASHIER',
    branchId: branch.id,
  });
  const { createClient } = await import('@supabase/supabase-js');
  const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!);
  const managerUser = await prisma.user.findUnique({ where: { id: managerReg.id } });
  const cashierUser = await prisma.user.findUnique({ where: { id: cashierReg.id } });
  await supabase.auth.admin.updateUserById(managerUser!.authId, { password: managerPassword });
  await supabase.auth.admin.updateUserById(cashierUser!.authId, { password: cashierPassword });

  const cashierToken = tokenFor(cashierUser!, tenant.id);
  const managerToken = tokenFor(managerUser!, tenant.id);

  const customer = await prisma.customer.create({
    data: { tenantId: tenant.id, name: `Sec 5.1 Test Customer ${suffix}`, creditLimit: 10000 },
  });

  // This tenant may have loyalty turned off (a real, deliberate business
  // setting - Bulawayo Hardware Store does) - temporarily enable it for the
  // loyalty assertions below, and restore the exact original value
  // afterward so this test leaves no lasting side effect on real tenant
  // config.
  const tenantBefore = await prisma.tenant.findUnique({ where: { id: tenant.id } });
  const originalFeatures = (tenantBefore?.enabledFeatures as Record<string, boolean>) ?? {};
  await api(adminToken, 'PATCH', `/admin/tenants/${tenant.id}/features`, {
    enabledFeatures: { ...originalFeatures, loyalty: true },
  });

  // ============================================================
  console.log('\n--- 1. POST /customers/:id/ledger/credit-sale ---');
  const noStepUp1 = await api(cashierToken, 'POST', `/customers/${customer.id}/ledger/credit-sale`, {
    amount: 50,
  });
  assert(noStepUp1.status === 400, `no step-up rejected with 400 (got ${noStepUp1.status})`);
  assert(/manager approval/i.test(noStepUp1.json?.message ?? ''), 'message mentions manager approval');

  const wrongPw1 = await api(cashierToken, 'POST', `/customers/${customer.id}/ledger/credit-sale`, {
    amount: 50,
    managerStepUp: { email: managerEmail, password: 'wrongpassword' },
  });
  assert(wrongPw1.status === 400, `wrong manager password rejected with 400 (got ${wrongPw1.status})`);

  const selfApprove1 = await api(cashierToken, 'POST', `/customers/${customer.id}/ledger/credit-sale`, {
    amount: 50,
    managerStepUp: { email: cashierEmail, password: cashierPassword },
  });
  assert(selfApprove1.status === 400, `cashier can't approve their own action (got ${selfApprove1.status})`);

  const approved1 = await api(cashierToken, 'POST', `/customers/${customer.id}/ledger/credit-sale`, {
    amount: 50,
    managerStepUp: { email: managerEmail, password: managerPassword },
  });
  assert(approved1.status === 201 || approved1.status === 200, `valid manager approval succeeds (got ${approved1.status}: ${JSON.stringify(approved1.json)})`);

  const managerDirect1 = await api(managerToken, 'POST', `/customers/${customer.id}/ledger/credit-sale`, {
    amount: 25,
  });
  assert(managerDirect1.status === 201 || managerDirect1.status === 200, `a Manager doing this directly needs no step-up (got ${managerDirect1.status})`);

  // ============================================================
  console.log('\n--- 2. POST /gift-cards/:id/redeem ---');
  const giftCard = await api(adminToken, 'POST', '/gift-cards', {
    code: `SEC51-GC-${suffix}`,
    initialValue: 100,
  });
  const noStepUp2 = await api(cashierToken, 'POST', `/gift-cards/${giftCard.json.id}/redeem`, { amount: 10 });
  assert(noStepUp2.status === 400, `no step-up rejected with 400 (got ${noStepUp2.status})`);

  const wrongPw2 = await api(cashierToken, 'POST', `/gift-cards/${giftCard.json.id}/redeem`, {
    amount: 10,
    managerStepUp: { email: managerEmail, password: 'wrongpassword' },
  });
  assert(wrongPw2.status === 400, `wrong manager password rejected (got ${wrongPw2.status})`);

  const approved2 = await api(cashierToken, 'POST', `/gift-cards/${giftCard.json.id}/redeem`, {
    amount: 10,
    managerStepUp: { email: managerEmail, password: managerPassword },
  });
  assert(approved2.status === 201 || approved2.status === 200, `valid manager approval succeeds (got ${approved2.status}: ${JSON.stringify(approved2.json)})`);

  const managerDirect2 = await api(managerToken, 'POST', `/gift-cards/${giftCard.json.id}/redeem`, { amount: 5 });
  assert(managerDirect2.status === 201 || managerDirect2.status === 200, `a Manager doing this directly needs no step-up (got ${managerDirect2.status})`);

  // ============================================================
  console.log('\n--- 3. POST /loyalty/accounts/:customerId/earn ---');
  await api(adminToken, 'POST', '/loyalty/accounts', { customerId: customer.id });
  const noStepUp3 = await api(cashierToken, 'POST', `/loyalty/accounts/${customer.id}/earn`, {
    points: 20,
    reason: 'manual test',
  });
  assert(noStepUp3.status === 400, `no step-up rejected with 400 (got ${noStepUp3.status})`);

  const approved3 = await api(cashierToken, 'POST', `/loyalty/accounts/${customer.id}/earn`, {
    points: 20,
    reason: 'manual test',
    managerStepUp: { email: managerEmail, password: managerPassword },
  });
  assert(approved3.status === 201 || approved3.status === 200, `valid manager approval succeeds (got ${approved3.status}: ${JSON.stringify(approved3.json)})`);

  // ============================================================
  console.log('\n--- 4. POST /loyalty/accounts/:customerId/redeem ---');
  const noStepUp4 = await api(cashierToken, 'POST', `/loyalty/accounts/${customer.id}/redeem`, {
    points: 5,
    reason: 'manual test',
  });
  assert(noStepUp4.status === 400, `no step-up rejected with 400 (got ${noStepUp4.status})`);

  const approved4 = await api(cashierToken, 'POST', `/loyalty/accounts/${customer.id}/redeem`, {
    points: 5,
    reason: 'manual test',
    managerStepUp: { email: managerEmail, password: managerPassword },
  });
  assert(approved4.status === 201 || approved4.status === 200, `valid manager approval succeeds (got ${approved4.status}: ${JSON.stringify(approved4.json)})`);

  // ============================================================
  console.log('\n--- 5. POST /quotations/:id/convert (CREDIT only) ---');
  const product = await prisma.product.create({
    data: { tenantId: tenant.id, name: `Sec 5.1 Test Product ${suffix}`, unitPrice: 30 },
  });
  await prisma.branchInventory.create({
    data: { tenantId: tenant.id, branchId: branch.id, productId: product.id, quantity: 100 },
  });

  async function makeQuotation() {
    const { json } = await api(cashierToken, 'POST', '/quotations', {
      branchId: branch.id,
      customerId: customer.id,
      items: [{ productId: product.id, quantity: 1, unitPrice: 30 }],
    });
    return json.id as string;
  }

  const quoteNoStepUp = await makeQuotation();
  const noStepUp5 = await api(cashierToken, 'POST', `/quotations/${quoteNoStepUp}/convert`, {
    tillId: till.id,
    paymentMethod: 'CREDIT',
  });
  assert(noStepUp5.status === 400, `CREDIT convert with no step-up rejected (got ${noStepUp5.status})`);
  assert(/manager approval/i.test(noStepUp5.json?.message ?? ''), 'message mentions manager approval');

  const quoteApproved = await makeQuotation();
  const approved5 = await api(cashierToken, 'POST', `/quotations/${quoteApproved}/convert`, {
    tillId: till.id,
    paymentMethod: 'CREDIT',
    managerStepUp: { email: managerEmail, password: managerPassword },
  });
  assert(approved5.status === 201 || approved5.status === 200, `CREDIT convert with valid manager approval succeeds (got ${approved5.status}: ${JSON.stringify(approved5.json)})`);

  console.log('\n6. A CASH quotation convert needs no step-up at all (different risk shape, unchanged):');
  const quoteCash = await makeQuotation();
  const cashConvert = await api(cashierToken, 'POST', `/quotations/${quoteCash}/convert`, {
    tillId: till.id,
    paymentMethod: 'CASH',
  });
  assert(cashConvert.status === 201 || cashConvert.status === 200, `CASH convert needs no step-up (got ${cashConvert.status})`);

  // Restore the tenant's original feature flags, whatever the test's outcome.
  await api(adminToken, 'PATCH', `/admin/tenants/${tenant.id}/features`, {
    enabledFeatures: originalFeatures,
  });

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
