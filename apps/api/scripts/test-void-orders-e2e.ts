// End-to-end test for Stage 5: Void/reversal authority + step-up authentication.
// Requires the dev server running on localhost:3000, the void schema migration applied
// (Order.voidedAt/voidedBy/voidReason, MovementType.VOID, JournalReferenceType.ORDER_VOID)
// and `npx prisma generate` re-run.
// Run with: npx ts-node scripts/test-void-orders-e2e.ts
import { PrismaClient } from '@prisma/client';
import * as jwt from 'jsonwebtoken';
import 'dotenv/config';

const prisma = new PrismaClient();
const BASE_URL = 'http://localhost:3000';
const TEST_PASSWORD = 'VoidTest123!';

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

function mintToken(user: { id: string; email: string; role: string; tenantId: string | null }) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, tenantId: user.tenantId },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );
}

async function main() {
  console.log('=== Void/reversal + step-up auth end-to-end test ===\n');

  const superAdmin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' } });
  if (!superAdmin) throw new Error('No SUPER_ADMIN user found');
  const superAdminToken = mintToken(superAdmin as any);

  // --- Set up a fresh tenant with a real Supabase-backed password, so step-up
  // verification actually exercises signInWithPassword rather than a minted JWT. ---
  const suffix = Date.now();
  const email = `void-test-${suffix}@example.com`;
  const regRes = await api('', 'POST', '/auth/register', {
    businessName: `Void Test Biz ${suffix}`,
    subdomain: `void-test-${suffix}`,
    ownerName: 'Void Test Owner',
    email,
    password: TEST_PASSWORD,
  });
  assert(regRes.status === 201, `Registered fresh tenant - status ${regRes.status}`);
  const tenantId = regRes.json.tenantId;

  const approveRes = await api(superAdminToken, 'PATCH', `/admin/tenants/${tenantId}/approve`);
  assert(approveRes.status === 200, `Tenant approved - status ${approveRes.status}`);

  await api(superAdminToken, 'POST', '/accounting/chart-of-accounts/seed');
  // seedChartOfAccounts needs to run in the new tenant's own context - re-seed via a
  // token scoped to it below once the ADMIN logs in (the endpoint reads tenantId off
  // the caller's own token, so a SUPER_ADMIN call above is a no-op against tenantId=null).

  const branchA = await prisma.branch.create({ data: { tenantId, name: 'Branch A' } });
  const branchB = await prisma.branch.create({ data: { tenantId, name: 'Branch B' } });
  const tillA = await prisma.till.create({ data: { tenantId, branchId: branchA.id, label: 'Till A' } });

  const adminUser = await prisma.user.findFirst({ where: { tenantId, role: 'ADMIN' } });
  if (!adminUser) throw new Error('Admin user not found for new tenant');

  const loginRes = await api('', 'POST', '/auth/login', { email, password: TEST_PASSWORD });
  assert(loginRes.status === 201 || loginRes.status === 200, `ADMIN logged in for real - status ${loginRes.status}`);
  const adminToken = loginRes.json.accessToken;

  await api(adminToken, 'POST', '/accounting/chart-of-accounts/seed');

  // A MANAGER pinned to Branch B, to prove the branch-scope guard blocks voiding a
  // Branch A order.
  const managerAuth = await prisma.user.findFirst({ where: { tenantId, role: 'MANAGER' } });
  // No manager exists yet for a freshly registered tenant - create one directly (there's
  // no public endpoint to create a Supabase user; only the /staff invite flow does, and
  // it isn't needed for this branch-scope check, which just needs a role+branchId).
  let managerUser = managerAuth;
  if (!managerUser) {
    // Reuse the admin's own authId is not possible (unique) - mint a synthetic user row
    // scoped only for the JWT role/branch check, which validate() falls back to trusting
    // when the DB lookup fails is NOT what we want here, so give it a real authId string
    // that just won't resolve via Supabase (irrelevant - this user never logs in with a
    // password, only ever used via a minted JWT against endpoints that trust the DB row).
    managerUser = await prisma.user.create({
      data: {
        tenantId,
        email: `void-manager-${suffix}@example.com`,
        name: 'Void Test Manager',
        role: 'MANAGER',
        authId: `synthetic-${suffix}`,
        branchId: branchB.id,
      },
    });
  }
  const managerToken = mintToken({ id: managerUser.id, email: managerUser.email, role: 'MANAGER', tenantId });

  const cashierUser = await prisma.user.create({
    data: {
      tenantId,
      email: `void-cashier-${suffix}@example.com`,
      name: 'Void Test Cashier',
      role: 'CASHIER',
      authId: `synthetic-cashier-${suffix}`,
      branchId: branchA.id,
    },
  });
  const cashierToken = mintToken({ id: cashierUser.id, email: cashierUser.email, role: 'CASHIER', tenantId });

  const customer = await prisma.customer.create({
    data: { tenantId, name: 'Void Test Customer', creditLimit: 1000 },
  });

  console.log('\n--- Test 1: basic void (CASH order) - stock restored, journal reversed ---');
  const product1 = await prisma.product.create({
    data: { tenantId, name: `Void Product 1 ${suffix}`, sku: `VP1-${suffix}`, unitPrice: 50 },
  });
  await prisma.branchInventory.create({
    data: { tenantId, branchId: branchA.id, productId: product1.id, quantity: 10 },
  });

  const order1Res = await api(adminToken, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: tillA.id,
    paymentMethod: 'CASH',
    items: [{ productId: product1.id, quantity: 3, unitPrice: 50 }],
  });
  assert(order1Res.status === 201, `Order created - status ${order1Res.status}`);
  const order1Id = order1Res.json.id;

  const stockAfterSale = await prisma.branchInventory.findUnique({
    where: { branchId_productId: { branchId: branchA.id, productId: product1.id } },
  });
  assert(stockAfterSale?.quantity === 7, `Stock decremented to 7 after sale (got ${stockAfterSale?.quantity})`);

  console.log('\n--- Test 2: wrong password rejected, nothing changed ---');
  const wrongPwRes = await api(adminToken, 'POST', `/orders/${order1Id}/void`, {
    password: 'definitely-wrong-password',
    reason: 'testing wrong password',
  });
  // 400, not 401 - a mistyped confirmation password must never trigger the frontend's
  // "session expired" auto-logout, which is hardwired to any 401 response.
  assert(wrongPwRes.status === 400, `Wrong password rejected - status ${wrongPwRes.status}`);
  const orderStillActive = await prisma.order.findUnique({ where: { id: order1Id } });
  assert(orderStillActive?.status === 'COMPLETED', 'Order still COMPLETED after wrong-password attempt');
  const stockUnchanged = await prisma.branchInventory.findUnique({
    where: { branchId_productId: { branchId: branchA.id, productId: product1.id } },
  });
  assert(stockUnchanged?.quantity === 7, 'Stock unchanged after wrong-password attempt');

  console.log('\n--- Test 3: CASHIER cannot void (role guard) ---');
  const cashierVoidRes = await api(cashierToken, 'POST', `/orders/${order1Id}/void`, {
    password: TEST_PASSWORD,
  });
  assert(cashierVoidRes.status === 403, `Cashier void rejected - status ${cashierVoidRes.status}`);

  console.log('\n--- Test 4: MANAGER on a different branch cannot void (branch scope guard) ---');
  const wrongBranchVoidRes = await api(managerToken, 'POST', `/orders/${order1Id}/void`, {
    password: TEST_PASSWORD,
  });
  assert(wrongBranchVoidRes.status === 403, `Manager (Branch B) void of Branch A order rejected - status ${wrongBranchVoidRes.status}`);

  console.log('\n--- Test 5: correct password voids successfully ---');
  const voidRes = await api(adminToken, 'POST', `/orders/${order1Id}/void`, {
    password: TEST_PASSWORD,
    reason: 'Customer changed their mind',
  });
  assert(voidRes.status === 201 || voidRes.status === 200, `Void succeeded - status ${voidRes.status}`);
  assert(voidRes.json.status === 'VOIDED', `Order status is VOIDED (got ${voidRes.json.status})`);
  assert(voidRes.json.voidReason === 'Customer changed their mind', 'voidReason stored correctly');
  assert(!!voidRes.json.voidedAt, 'voidedAt stamped');
  assert(voidRes.json.voidedBy === adminUser.id, 'voidedBy is the acting admin');

  const stockAfterVoid = await prisma.branchInventory.findUnique({
    where: { branchId_productId: { branchId: branchA.id, productId: product1.id } },
  });
  assert(stockAfterVoid?.quantity === 10, `Stock restored to 10 after void (got ${stockAfterVoid?.quantity})`);

  const voidMovement = await prisma.inventoryMovement.findFirst({
    where: { productId: product1.id, movementType: 'VOID', referenceId: order1Id },
  });
  assert(!!voidMovement && voidMovement.quantity === 3, 'VOID InventoryMovement logged with +3 (append-only, original SALE movement untouched)');

  const originalSaleMovement = await prisma.inventoryMovement.findFirst({
    where: { productId: product1.id, movementType: 'SALE', referenceId: order1Id },
  });
  assert(!!originalSaleMovement && originalSaleMovement.quantity === -3, 'Original SALE movement is untouched (append-only)');

  const reversalJournal = await prisma.journalEntry.findFirst({
    where: { tenantId, referenceType: 'ORDER_VOID', referenceId: order1Id },
    include: { lines: true },
  });
  assert(!!reversalJournal, 'Reversing ORDER_VOID journal entry exists');
  const debitTotal = reversalJournal!.lines.filter((l) => l.direction === 'DEBIT').reduce((s, l) => s + Number(l.amount), 0);
  const creditTotal = reversalJournal!.lines.filter((l) => l.direction === 'CREDIT').reduce((s, l) => s + Number(l.amount), 0);
  assert(Math.abs(debitTotal - creditTotal) < 0.01, `Reversal journal is balanced (debit ${debitTotal}, credit ${creditTotal})`);
  assert(debitTotal === 150, `Reversal journal totals the sale amount (got ${debitTotal})`);

  const originalSaleJournal = await prisma.journalEntry.findFirst({
    where: { tenantId, referenceType: 'ORDER', referenceId: order1Id },
  });
  assert(!!originalSaleJournal, 'Original ORDER journal entry still exists untouched (append-only)');

  console.log('\n--- Test 6: cannot void an already-voided order ---');
  const reVoidRes = await api(adminToken, 'POST', `/orders/${order1Id}/void`, { password: TEST_PASSWORD });
  assert(reVoidRes.status === 400, `Re-voiding rejected - status ${reVoidRes.status}`);

  console.log('\n--- Test 7: CREDIT order void reverses the customer ledger ---');
  const product2 = await prisma.product.create({
    data: { tenantId, name: `Void Product 2 ${suffix}`, sku: `VP2-${suffix}`, unitPrice: 100 },
  });
  await prisma.branchInventory.create({
    data: { tenantId, branchId: branchA.id, productId: product2.id, quantity: 5 },
  });
  const creditOrderRes = await api(adminToken, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: tillA.id,
    paymentMethod: 'CREDIT',
    customerId: customer.id,
    items: [{ productId: product2.id, quantity: 1, unitPrice: 100 }],
  });
  assert(creditOrderRes.status === 201, `Credit order created - status ${creditOrderRes.status}`);
  const creditOrderId = creditOrderRes.json.id;

  const balanceAfterCreditSale = await prisma.customerLedgerEntry.findFirst({
    where: { customerId: customer.id, orderId: creditOrderId },
    orderBy: { createdAt: 'desc' },
  });
  assert(Number(balanceAfterCreditSale?.runningBalance) === 100, `Customer owes 100 after credit sale (got ${balanceAfterCreditSale?.runningBalance})`);

  const voidCreditRes = await api(adminToken, 'POST', `/orders/${creditOrderId}/void`, { password: TEST_PASSWORD });
  assert(voidCreditRes.status === 201 || voidCreditRes.status === 200, `Credit order void succeeded - status ${voidCreditRes.status}`);

  const balanceAfterVoid = await prisma.customerLedgerEntry.findFirst({
    where: { customerId: customer.id },
    orderBy: { createdAt: 'desc' },
  });
  assert(Number(balanceAfterVoid?.runningBalance) === 0, `Customer owes 0 after void reverses the credit sale (got ${balanceAfterVoid?.runningBalance})`);

  console.log('\n--- Test 8: loyalty earn is reversed on void ---');
  const product3 = await prisma.product.create({
    data: { tenantId, name: `Void Product 3 ${suffix}`, sku: `VP3-${suffix}`, unitPrice: 200 },
  });
  await prisma.branchInventory.create({
    data: { tenantId, branchId: branchA.id, productId: product3.id, quantity: 5 },
  });
  const earnOrderRes = await api(adminToken, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: tillA.id,
    paymentMethod: 'CASH',
    customerId: customer.id,
    items: [{ productId: product3.id, quantity: 1, unitPrice: 200 }],
  });
  assert(earnOrderRes.status === 201, `Loyalty-earning order created - status ${earnOrderRes.status}`);
  const earnOrderId = earnOrderRes.json.id;

  const loyaltyAccountBefore = await prisma.loyaltyAccount.findUnique({ where: { customerId: customer.id } });
  assert((loyaltyAccountBefore?.pointsBalance ?? 0) === 20, `20 points earned on $200 sale at default 0.1 rate (got ${loyaltyAccountBefore?.pointsBalance})`);

  const voidEarnRes = await api(adminToken, 'POST', `/orders/${earnOrderId}/void`, { password: TEST_PASSWORD });
  assert(voidEarnRes.status === 201 || voidEarnRes.status === 200, `Loyalty-earning order void succeeded - status ${voidEarnRes.status}`);

  const loyaltyAccountAfter = await prisma.loyaltyAccount.findUnique({ where: { customerId: customer.id } });
  assert(loyaltyAccountAfter?.pointsBalance === 0, `Points balance back to 0 after void reverses the earn (got ${loyaltyAccountAfter?.pointsBalance})`);

  console.log('\n--- Test 9: loyalty redemption is reversed on void (points given back) ---');
  // Re-earn points to redeem against.
  await api(adminToken, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: tillA.id,
    paymentMethod: 'CASH',
    customerId: customer.id,
    items: [{ productId: product3.id, quantity: 1, unitPrice: 200 }],
  });
  const beforeRedeem = await prisma.loyaltyAccount.findUnique({ where: { customerId: customer.id } });
  assert(beforeRedeem?.pointsBalance === 20, `Re-earned 20 points to redeem against (got ${beforeRedeem?.pointsBalance})`);

  const redeemOrderRes = await api(adminToken, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: tillA.id,
    paymentMethod: 'CASH',
    customerId: customer.id,
    loyaltyPointsRedeemed: 10,
    awardLoyaltyPoints: false,
    items: [{ productId: product1.id, quantity: 1, unitPrice: 50 }],
  });
  assert(redeemOrderRes.status === 201, `Redemption order created - status ${redeemOrderRes.status}`);
  const redeemOrderId = redeemOrderRes.json.id;

  const afterRedeem = await prisma.loyaltyAccount.findUnique({ where: { customerId: customer.id } });
  assert(afterRedeem?.pointsBalance === 10, `10 points left after redeeming 10 of 20 (got ${afterRedeem?.pointsBalance})`);

  const voidRedeemRes = await api(adminToken, 'POST', `/orders/${redeemOrderId}/void`, { password: TEST_PASSWORD });
  assert(voidRedeemRes.status === 201 || voidRedeemRes.status === 200, `Redemption order void succeeded - status ${voidRedeemRes.status}`);

  const afterVoidRedeem = await prisma.loyaltyAccount.findUnique({ where: { customerId: customer.id } });
  assert(afterVoidRedeem?.pointsBalance === 20, `Points restored to 20 after void gives back the redeemed points (got ${afterVoidRedeem?.pointsBalance})`);

  console.log('\n--- Test 10: gift card redemption is reversed on void ---');
  const giftCardRes = await api(adminToken, 'POST', '/gift-cards', {
    code: `VOID-GC-${suffix}`,
    initialValue: 100,
  });
  assert(giftCardRes.status === 201, `Gift card issued - status ${giftCardRes.status}`);
  const giftCardId = giftCardRes.json.id;

  const gcRedeemRes = await api(adminToken, 'POST', `/gift-cards/${giftCardId}/redeem`, { amount: 50 });
  assert(gcRedeemRes.status === 201, `Gift card pre-redeemed for the order - status ${gcRedeemRes.status}`);
  // The order call itself doesn't call gift-cards redeem (that already happened above,
  // matching the existing checkout pattern) - it just needs giftCardAmount for the split,
  // and the GiftCardTransaction needs orderId set. Since redeem() above didn't have an
  // orderId yet, create the order first is circular - so instead directly attach the
  // orderId onto that transaction after order creation, matching how the real POS flow
  // calls redeem() with the order's id once it's known.

  const gcOrderRes = await api(adminToken, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: tillA.id,
    paymentMethod: 'CASH',
    giftCardAmount: 50,
    items: [{ productId: product2.id, quantity: 1, unitPrice: 100 }],
  });
  assert(gcOrderRes.status === 201, `Gift-card-assisted order created - status ${gcOrderRes.status}`);
  const gcOrderId = gcOrderRes.json.id;

  const gcTxn = await prisma.giftCardTransaction.findFirst({
    where: { giftCardId, amount: 50 },
    orderBy: { createdAt: 'desc' },
  });
  await prisma.giftCardTransaction.update({ where: { id: gcTxn!.id }, data: { orderId: gcOrderId } });

  const cardBeforeVoid = await prisma.giftCard.findUnique({ where: { id: giftCardId } });
  assert(Number(cardBeforeVoid?.currentBalance) === 50, `Gift card balance is 50 before void (got ${cardBeforeVoid?.currentBalance})`);

  const voidGcRes = await api(adminToken, 'POST', `/orders/${gcOrderId}/void`, { password: TEST_PASSWORD });
  assert(voidGcRes.status === 201 || voidGcRes.status === 200, `Gift-card order void succeeded - status ${voidGcRes.status}`);

  const cardAfterVoid = await prisma.giftCard.findUnique({ where: { id: giftCardId } });
  assert(Number(cardAfterVoid?.currentBalance) === 100, `Gift card balance restored to 100 after void (got ${cardAfterVoid?.currentBalance})`);
  assert(cardAfterVoid?.status === 'ACTIVE', `Gift card status is ACTIVE (got ${cardAfterVoid?.status})`);

  console.log('\n--- Test 11: an order with a non-rejected return cannot be voided directly ---');
  const product4 = await prisma.product.create({
    data: { tenantId, name: `Void Product 4 ${suffix}`, sku: `VP4-${suffix}`, unitPrice: 60 },
  });
  await prisma.branchInventory.create({
    data: { tenantId, branchId: branchA.id, productId: product4.id, quantity: 5 },
  });
  const returnableOrderRes = await api(adminToken, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: tillA.id,
    paymentMethod: 'CASH',
    items: [{ productId: product4.id, quantity: 2, unitPrice: 60 }],
  });
  const returnableOrderId = returnableOrderRes.json.id;

  const returnRes = await api(adminToken, 'POST', '/returns', {
    orderId: returnableOrderId,
    reason: 'Testing void-with-return block',
    items: [{ productId: product4.id, quantity: 1 }],
  });
  assert(returnRes.status === 201, `Return created against the order - status ${returnRes.status}`);

  const blockedVoidRes = await api(adminToken, 'POST', `/orders/${returnableOrderId}/void`, { password: TEST_PASSWORD });
  assert(blockedVoidRes.status === 400, `Voiding an order with an active return is blocked - status ${blockedVoidRes.status}`);

  console.log('\n=== Results:', passed, 'passed,', failed, 'failed ===');
}

main().finally(() => prisma.$disconnect());
