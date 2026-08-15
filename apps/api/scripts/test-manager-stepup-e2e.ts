// End-to-end test for Sections 5.2/5.3: Manager -> Admin step-up tier.
//   5.2 gated: Order Void (Manager-performed), supplier payment, cheque
//   clear, fixed-asset dispose, purchase-order receive.
//   5.3: Order Void by an ADMIN caller now needs NO step-up at all (was
//   previously required to re-verify their own password unconditionally).
// Also confirms the customer ledger correction endpoint was deliberately
// left ungated (a past decision, not revisited by 5.2).
//
// Update (later, explicit client request): Return complete's step-up was
// REMOVED - reversed deliberately, not an oversight. It's no longer part
// of the gated suite above; see test #6 below, which now confirms the
// opposite (a Manager can complete a return directly, no approval step).
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-manager-stepup-e2e.ts
import { PrismaClient } from '@prisma/client';
import * as jwt from 'jsonwebtoken';
import { createClient } from '@supabase/supabase-js';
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
  console.log('=== Manager -> Admin step-up (Sections 5.2/5.3) - end-to-end test ===\n');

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

  const superAdminUser = await prisma.user.findFirst({ where: { role: 'ADMIN', tenantId: tenant.id } });
  if (!superAdminUser) throw new Error('No ADMIN user found for this tenant');
  const bootstrapAdminToken = tokenFor(superAdminUser, tenant.id);

  const suffix = Date.now();
  const adminEmail = `sec52-admin-${suffix}@test.com`;
  const adminPassword = 'AdminPass123';
  const managerEmail = `sec52-manager-${suffix}@test.com`;
  const managerPassword = 'ManagerPass123';

  // A real second Admin + a real Manager, both with known passwords -
  // verifyPassword re-authenticates against Supabase directly, so a
  // synthetic JWT alone isn't enough for the approval check itself.
  const { json: adminReg } = await api(bootstrapAdminToken, 'POST', '/staff', {
    name: 'Sec 5.2 Test Admin',
    email: adminEmail,
    role: 'ADMIN',
  });
  const { json: managerReg } = await api(bootstrapAdminToken, 'POST', '/staff', {
    name: 'Sec 5.2 Test Manager',
    email: managerEmail,
    role: 'MANAGER',
    branchId: branch.id,
  });
  const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!);
  const adminUser = await prisma.user.findUnique({ where: { id: adminReg.id } });
  const managerUser = await prisma.user.findUnique({ where: { id: managerReg.id } });
  await supabase.auth.admin.updateUserById(adminUser!.authId, { password: adminPassword });
  await supabase.auth.admin.updateUserById(managerUser!.authId, { password: managerPassword });

  const adminToken = tokenFor(adminUser!, tenant.id);
  const managerToken = tokenFor(managerUser!, tenant.id);

  const product = await prisma.product.create({
    data: { tenantId: tenant.id, name: `Sec 5.2 Test Product ${suffix}`, unitPrice: 40 },
  });
  await prisma.branchInventory.create({
    data: { tenantId: tenant.id, branchId: branch.id, productId: product.id, quantity: 100 },
  });
  const customer = await prisma.customer.create({
    data: { tenantId: tenant.id, name: `Sec 5.2 Test Customer ${suffix}`, creditLimit: 10000 },
  });
  const supplier = await prisma.supplier.create({
    data: { tenantId: tenant.id, name: `Sec 5.2 Test Supplier ${suffix}` },
  });

  // Generic "run the standard 5-case suite" against one action, given a
  // factory that creates a fresh actionable resource id each time it's
  // called (since most of these actions only succeed once per resource).
  async function runStepUpSuite(
    label: string,
    makeResource: () => Promise<string>,
    call: (token: string, resourceId: string, body?: any) => Promise<{ status: number; json: any }>,
  ) {
    console.log(`\n--- ${label} ---`);

    const r1 = await makeResource();
    const noStepUp = await call(managerToken, r1);
    assert(noStepUp.status === 400, `no step-up rejected with 400 (got ${noStepUp.status})`);
    assert(/admin approval/i.test(noStepUp.json?.message ?? ''), 'message mentions admin approval');

    const wrongPw = await call(managerToken, r1, { adminStepUp: { email: adminEmail, password: 'wrongpassword' } });
    assert(wrongPw.status === 400, `wrong admin password rejected with 400 (got ${wrongPw.status})`);

    const selfApprove = await call(managerToken, r1, {
      adminStepUp: { email: managerEmail, password: managerPassword },
    });
    assert(selfApprove.status === 400, `manager can't approve their own action (got ${selfApprove.status})`);

    const approved = await call(managerToken, r1, {
      adminStepUp: { email: adminEmail, password: adminPassword },
    });
    assert(
      approved.status === 201 || approved.status === 200,
      `valid admin approval succeeds (got ${approved.status}: ${JSON.stringify(approved.json)})`,
    );

    const r2 = await makeResource();
    const adminDirect = await call(adminToken, r2);
    assert(
      adminDirect.status === 201 || adminDirect.status === 200,
      `an Admin doing this directly needs no step-up (got ${adminDirect.status})`,
    );
  }

  // ============================================================
  await runStepUpSuite(
    '1. POST /orders/:id/void (Manager needs Admin approval; Admin needs none - 5.2+5.3)',
    async () => {
      const { json } = await api(adminToken, 'POST', '/orders', {
        branchId: branch.id,
        tillId: till.id,
        paymentMethod: 'CASH',
        items: [{ productId: product.id, quantity: 1, unitPrice: 40 }],
      });
      return json.id;
    },
    (token, orderId, body) => api(token, 'POST', `/orders/${orderId}/void`, body ?? {}),
  );

  // ============================================================
  await runStepUpSuite(
    '2. POST /suppliers/:id/ledger/payment',
    async () => supplier.id, // same supplier is fine - payment has no once-only lifecycle
    (token, supplierId, body) =>
      api(token, 'POST', `/suppliers/${supplierId}/ledger/payment`, {
        amount: 5,
        paymentMethod: 'CASH',
        ...body,
      }),
  );

  // ============================================================
  await runStepUpSuite(
    '3. POST /cheques/:id/clear',
    async () => {
      const { json } = await api(adminToken, 'POST', '/cheques', {
        chequeNumber: `CHQ-${Date.now()}-${Math.random()}`,
        bankName: 'Test Bank',
        amount: 20,
        relatedType: 'SUPPLIER_PAYMENT',
        supplierId: supplier.id,
        issuedDate: new Date().toISOString(),
      });
      return json.id;
    },
    (token, chequeId, body) => api(token, 'POST', `/cheques/${chequeId}/clear`, body ?? {}),
  );

  // ============================================================
  await runStepUpSuite(
    '4. POST /fixed-assets/:id/dispose',
    async () => {
      const { json } = await api(adminToken, 'POST', '/fixed-assets', {
        branchId: branch.id,
        name: `Sec 5.2 Test Asset ${Date.now()}-${Math.random()}`,
        purchasePrice: 1000,
        purchaseDate: new Date().toISOString(),
        depreciationMethod: 'NONE',
      });
      return json.id;
    },
    (token, assetId, body) => api(token, 'POST', `/fixed-assets/${assetId}/dispose`, body ?? {}),
  );

  // ============================================================
  await runStepUpSuite(
    '5. POST /purchase-orders/:id/receive',
    async () => {
      const { json: po } = await api(adminToken, 'POST', '/purchase-orders', {
        branchId: branch.id,
        supplierId: supplier.id,
        items: [{ productId: product.id, quantity: 1, unitCost: 10 }],
      });
      await api(adminToken, 'POST', `/purchase-orders/${po.id}/send`);
      return po.id;
    },
    (token, poId, body) => api(token, 'POST', `/purchase-orders/${poId}/receive`, body ?? {}),
  );

  // ============================================================
  console.log('\n--- 6. POST /returns/:id/complete (step-up REMOVED - Manager completes directly, no approval) ---');
  {
    const { json: order } = await api(adminToken, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      items: [{ productId: product.id, quantity: 1, unitPrice: 40 }],
    });
    const { json: ret } = await api(managerToken, 'POST', '/returns', {
      orderId: order.id,
      reason: 'Sec 5.2 reversal test - return complete',
      items: [{ productId: product.id, quantity: 1 }],
    });
    await api(managerToken, 'POST', `/returns/${ret.id}/approve`);
    const managerComplete = await api(managerToken, 'POST', `/returns/${ret.id}/complete`);
    assert(
      managerComplete.status === 201 || managerComplete.status === 200,
      `Manager completes a return directly, no step-up required (got ${managerComplete.status}: ${JSON.stringify(managerComplete.json)})`,
    );
  }

  // ============================================================
  console.log('\n7. Customer ledger correction stays ungated (a past deliberate decision, not revisited by 5.2):');
  const correction = await api(managerToken, 'POST', `/customers/${customer.id}/ledger/correction`, {
    direction: 'CREDIT',
    amount: 1,
    note: 'Sec 5.2 regression check',
  });
  assert(
    correction.status === 201 || correction.status === 200,
    `Manager can still do this with no step-up at all (got ${correction.status})`,
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
