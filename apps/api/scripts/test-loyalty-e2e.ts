// End-to-end test for Loyalty Points, including the auto-earn hook in orders.service.ts.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-loyalty-e2e.ts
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
  console.log('=== Loyalty Points end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE' },
    include: { branches: { include: { tills: true } } },
  });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const branch = tenant.branches.find((b) => b.tills.length > 0) ?? tenant.branches[0];
  let till = branch.tills[0];
  if (!till) till = await prisma.till.create({ data: { tenantId: tenant.id, branchId: branch.id, label: 'Test Till' } });
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');

  const token = jwt.sign(
    { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );

  const suffix = Date.now();
  const product = await prisma.product.create({
    data: { tenantId: tenant.id, name: `Loyalty Test Product ${suffix}`, sku: `LOY-${suffix}`, unitPrice: 100 },
  });
  await prisma.branchInventory.create({
    data: { tenantId: tenant.id, branchId: branch.id, productId: product.id, quantity: 50 },
  });

  const customerRes = await api(token, 'POST', '/customers', { name: `Loyalty Customer ${suffix}` });
  const customer = customerRes.json;
  console.log(`  Created customer ${customer.id}`);

  console.log('\n--- Test 1: manual account creation + earn/redeem ---');
  const createAccountRes = await api(token, 'POST', '/loyalty/accounts', { customerId: customer.id });
  assert(createAccountRes.status === 201, `Loyalty account created - status ${createAccountRes.status}`);

  const dupAccountRes = await api(token, 'POST', '/loyalty/accounts', { customerId: customer.id });
  assert(dupAccountRes.status === 400, `Duplicate account creation rejected - status ${dupAccountRes.status}`);

  const earnRes = await api(token, 'POST', `/loyalty/accounts/${customer.id}/earn`, {
    points: 50,
    reason: 'Manual bonus',
  });
  assert(earnRes.status === 201, `Manual earn succeeds - status ${earnRes.status}`);

  const dbAccountAfterEarn = await prisma.loyaltyAccount.findUnique({ where: { customerId: customer.id } });
  assert(dbAccountAfterEarn?.pointsBalance === 50, `DB pointsBalance is 50 after manual earn (got ${dbAccountAfterEarn?.pointsBalance})`);

  const overRedeemRes = await api(token, 'POST', `/loyalty/accounts/${customer.id}/redeem`, {
    points: 1000,
    reason: 'Testing over-redeem',
  });
  assert(overRedeemRes.status === 400, `Over-redeem rejected - status ${overRedeemRes.status}`);

  const redeemRes = await api(token, 'POST', `/loyalty/accounts/${customer.id}/redeem`, {
    points: 20,
    reason: 'Redeemed for discount',
  });
  assert(redeemRes.status === 201, `Redeem succeeds - status ${redeemRes.status}`);

  const dbAccountAfterRedeem = await prisma.loyaltyAccount.findUnique({ where: { customerId: customer.id } });
  assert(dbAccountAfterRedeem?.pointsBalance === 30, `DB pointsBalance is 30 after redeem (got ${dbAccountAfterRedeem?.pointsBalance})`);

  const historyRes = await api(token, 'GET', `/loyalty/accounts/${customer.id}/history`);
  assert(historyRes.status === 200 && historyRes.json.length === 2, `History has 2 transactions (got ${historyRes.json?.length})`);

  console.log('\n--- Test 2: auto-earn on order creation (customer already has an account) ---');
  const orderRes = await api(token, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    customerId: customer.id,
    items: [{ productId: product.id, quantity: 3, unitPrice: 100 }], // total 300 -> 30 points
  });
  assert(orderRes.status === 201, `Order created with customerId - status ${orderRes.status}`);

  const dbAccountAfterOrder = await prisma.loyaltyAccount.findUnique({ where: { customerId: customer.id } });
  assert(dbAccountAfterOrder?.pointsBalance === 60, `DB pointsBalance is 60 after order auto-earn (30 -> +30) (got ${dbAccountAfterOrder?.pointsBalance})`);

  const orderLoyaltyTxn = await prisma.loyaltyTransaction.findFirst({
    where: { orderId: orderRes.json.id },
  });
  assert(!!orderLoyaltyTxn, 'LoyaltyTransaction logged referencing the order');
  assert(orderLoyaltyTxn?.points === 30, `Auto-earned transaction is 30 points for a $300 order (got ${orderLoyaltyTxn?.points})`);

  console.log('\n--- Test 3: auto-earn on order for a customer with NO existing loyalty account (auto-creates one) ---');
  const customer2Res = await api(token, 'POST', '/customers', { name: `Loyalty Customer No Account ${suffix}` });
  const customer2 = customer2Res.json;

  const noAccountBefore = await prisma.loyaltyAccount.findUnique({ where: { customerId: customer2.id } });
  assert(noAccountBefore === null, 'Customer 2 has no loyalty account before their first order');

  const order2Res = await api(token, 'POST', '/orders', {
    branchId: branch.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    customerId: customer2.id,
    items: [{ productId: product.id, quantity: 2, unitPrice: 100 }], // total 200 -> 20 points
  });
  assert(order2Res.status === 201, `Order for customer 2 created - status ${order2Res.status}`);

  const autoCreatedAccount = await prisma.loyaltyAccount.findUnique({ where: { customerId: customer2.id } });
  assert(!!autoCreatedAccount, 'Loyalty account auto-created for customer 2 on their first order');
  assert(autoCreatedAccount?.pointsBalance === 20, `Auto-created account has 20 points (got ${autoCreatedAccount?.pointsBalance})`);

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
