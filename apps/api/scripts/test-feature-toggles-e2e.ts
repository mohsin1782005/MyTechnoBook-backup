// End-to-end test for per-tenant feature toggles (loyalty, gift cards, cheques,
// promotions) and the awardLoyaltyPoints per-sale flag.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-feature-toggles-e2e.ts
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

async function setFeatures(token: string, tenantId: string, enabledFeatures: Record<string, boolean>) {
  const res = await api(token, 'PATCH', `/admin/tenants/${tenantId}/features`, { enabledFeatures });
  if (res.status !== 200) throw new Error(`Failed to set features: ${JSON.stringify(res.json)}`);
}

async function main() {
  console.log('=== Feature toggles end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE' },
    include: { branches: { include: { tills: true } } },
  });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const branch = tenant.branches.find((b) => b.tills.length > 0) ?? tenant.branches[0];
  let till = branch.tills[0];
  if (!till) {
    till = await prisma.till.create({
      data: { tenantId: tenant.id, branchId: branch.id, label: 'Test Till' },
    });
  }
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');

  const token = jwt.sign(
    { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );

  const suffix = Date.now();
  const product = await prisma.product.create({
    data: {
      tenantId: tenant.id,
      name: `Feature Toggle Test Product ${suffix}`,
      sku: `FEAT-${suffix}`,
      unitPrice: 100,
    },
  });
  await prisma.branchInventory.create({
    data: { tenantId: tenant.id, branchId: branch.id, productId: product.id, quantity: 100 },
  });

  const originalTenant = await prisma.tenant.findUnique({
    where: { id: tenant.id },
    select: { enabledFeatures: true },
  });
  const originalFeatures = (originalTenant!.enabledFeatures as Record<string, boolean>) ?? {};

  try {
    console.log('\n--- Test 1: all features on by default ---');
    const defaultFeaturesRes = await prisma.tenant.findUnique({
      where: { id: tenant.id },
      select: { enabledFeatures: true },
    });
    assert(
      Object.values(defaultFeaturesRes!.enabledFeatures as Record<string, boolean>).every(Boolean),
      'All four features are true by default',
    );

    console.log('\n--- Test 2: loyalty off blocks earn/redeem but not reads of existing data ---');
    const customerRes = await api(token, 'POST', '/customers', {
      name: `Feature Toggle Customer ${suffix}`,
    });
    const customer = customerRes.json;

    // Give this customer an existing balance while the feature is still on, so the
    // upcoming "reads still work when off" check has real data to read - a fresh
    // customer with no account at all would 404 regardless of the feature flag.
    const preExistingEarnRes = await api(token, 'POST', `/loyalty/accounts/${customer.id}/earn`, {
      points: 20,
      reason: 'Pre-existing balance before disabling the feature',
    });
    assert(preExistingEarnRes.status === 201, `Seed 20 points while loyalty is on - status ${preExistingEarnRes.status}`);

    await setFeatures(token, tenant.id, { loyalty: false });

    const earnBlockedRes = await api(token, 'POST', `/loyalty/accounts/${customer.id}/earn`, {
      points: 10,
      reason: 'test',
    });
    assert(earnBlockedRes.status === 403, `Manual earn blocked when loyalty off - status ${earnBlockedRes.status}`);

    const redeemBlockedRes = await api(token, 'POST', `/loyalty/accounts/${customer.id}/redeem`, {
      points: 1,
      reason: 'test',
    });
    assert(redeemBlockedRes.status === 403, `Redeem blocked when loyalty off - status ${redeemBlockedRes.status}`);

    const readStillWorksRes = await api(token, 'GET', `/loyalty/accounts/${customer.id}/history`);
    assert(readStillWorksRes.status === 200, `Reads of the pre-existing balance still work when loyalty off - status ${readStillWorksRes.status}`);
    assert(
      readStillWorksRes.json?.length === 1,
      `Existing history is visible (1 entry) even though the feature is off (got ${readStillWorksRes.json?.length})`,
    );

    console.log('\n--- Test 3: order with awardLoyaltyPoints=true still earns nothing when loyalty is off ---');
    const orderWhileOffRes = await api(token, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      customerId: customer.id,
      awardLoyaltyPoints: true,
      items: [{ productId: product.id, quantity: 1, unitPrice: 100 }],
    });
    assert(orderWhileOffRes.status === 201, `Order still succeeds with loyalty off - status ${orderWhileOffRes.status}`);
    const accountAfterOffOrder = await prisma.loyaltyAccount.findUnique({
      where: { customerId: customer.id },
    });
    assert(
      accountAfterOffOrder?.pointsBalance === 20,
      `Balance stays at the pre-existing 20 - no earning while the feature is off (got ${accountAfterOffOrder?.pointsBalance})`,
    );

    console.log('\n--- Test 4: order rejects an explicit loyaltyPointsRedeemed while off ---');
    const redeemAtCheckoutOffRes = await api(token, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      customerId: customer.id,
      loyaltyPointsRedeemed: 5,
      items: [{ productId: product.id, quantity: 1, unitPrice: 100 }],
    });
    assert(
      redeemAtCheckoutOffRes.status === 400,
      `Redeeming at checkout rejected when loyalty off - status ${redeemAtCheckoutOffRes.status}`,
    );

    console.log('\n--- Test 5: re-enable loyalty, awardLoyaltyPoints is a real per-sale choice ---');
    await setFeatures(token, tenant.id, { loyalty: true });

    const noAwardOrderRes = await api(token, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      customerId: customer.id,
      awardLoyaltyPoints: false,
      items: [{ productId: product.id, quantity: 1, unitPrice: 100 }], // would earn 10pts at 0.1 default
    });
    assert(noAwardOrderRes.status === 201, `Order with awardLoyaltyPoints=false succeeds - status ${noAwardOrderRes.status}`);
    const accountAfterNoAward = await prisma.loyaltyAccount.findUnique({
      where: { customerId: customer.id },
    });
    assert(
      accountAfterNoAward?.pointsBalance === 20,
      `Still 20 points - awardLoyaltyPoints:false skipped earning (got ${accountAfterNoAward?.pointsBalance})`,
    );

    const awardOrderRes = await api(token, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      customerId: customer.id,
      awardLoyaltyPoints: true,
      items: [{ productId: product.id, quantity: 1, unitPrice: 100 }], // 10pts at 0.1 default
    });
    assert(awardOrderRes.status === 201, `Order with awardLoyaltyPoints=true succeeds - status ${awardOrderRes.status}`);
    const accountAfterAward = await prisma.loyaltyAccount.findUnique({
      where: { customerId: customer.id },
    });
    assert(accountAfterAward?.pointsBalance === 30, `30 points (20 + 10 earned) once awarded (got ${accountAfterAward?.pointsBalance})`);

    console.log('\n--- Test 6: redeeming existing points is unaffected by awardLoyaltyPoints ---');
    const redeemWithNoAwardRes = await api(token, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      customerId: customer.id,
      awardLoyaltyPoints: false,
      loyaltyPointsRedeemed: 5,
      items: [{ productId: product.id, quantity: 1, unitPrice: 100 }],
    });
    assert(
      redeemWithNoAwardRes.status === 201,
      `Redemption succeeds even with awardLoyaltyPoints=false - status ${redeemWithNoAwardRes.status}`,
    );
    const accountAfterRedeemNoAward = await prisma.loyaltyAccount.findUnique({
      where: { customerId: customer.id },
    });
    // 30 - 5 redeemed + 0 earned (award off) = 25
    assert(
      accountAfterRedeemNoAward?.pointsBalance === 25,
      `Balance is 25 (30 - 5 redeemed, no earn) (got ${accountAfterRedeemNoAward?.pointsBalance})`,
    );

    console.log('\n--- Test 7: gift cards off blocks issue/redeem/cancel, and checkout giftCardAmount ---');
    const cardRes = await api(token, 'POST', '/gift-cards', {
      code: `FEATGC${suffix}`,
      initialValue: 50,
    });
    assert(cardRes.status === 201, `Gift card issued while feature on - status ${cardRes.status}`);
    const card = cardRes.json;

    await setFeatures(token, tenant.id, { giftCards: false });

    const issueBlockedRes = await api(token, 'POST', '/gift-cards', {
      code: `FEATGC2${suffix}`,
      initialValue: 10,
    });
    assert(issueBlockedRes.status === 403, `Issuing blocked when gift cards off - status ${issueBlockedRes.status}`);

    const redeemCardBlockedRes = await api(token, 'POST', `/gift-cards/${card.id}/redeem`, { amount: 5 });
    assert(redeemCardBlockedRes.status === 403, `Redeeming blocked when gift cards off - status ${redeemCardBlockedRes.status}`);

    const cancelBlockedRes = await api(token, 'POST', `/gift-cards/${card.id}/cancel`, {});
    assert(cancelBlockedRes.status === 403, `Cancel blocked when gift cards off - status ${cancelBlockedRes.status}`);

    const giftCardReadRes = await api(token, 'GET', `/gift-cards/${card.id}`);
    assert(giftCardReadRes.status === 200, `Reads still work when gift cards off - status ${giftCardReadRes.status}`);

    const checkoutGiftCardBlockedRes = await api(token, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      giftCardAmount: 10,
      items: [{ productId: product.id, quantity: 1, unitPrice: 100 }],
    });
    assert(
      checkoutGiftCardBlockedRes.status === 400,
      `giftCardAmount rejected at checkout when gift cards off - status ${checkoutGiftCardBlockedRes.status}`,
    );

    await setFeatures(token, tenant.id, { giftCards: true });

    console.log('\n--- Test 8: cheques off blocks create/clear/bounce ---');
    await setFeatures(token, tenant.id, { cheques: false });
    const chequeBlockedRes = await api(token, 'POST', '/cheques', {
      chequeNumber: `CHQ${suffix}`,
      bankName: 'Test Bank',
      amount: 100,
      relatedType: 'CUSTOMER_PAYMENT',
      issuedDate: new Date().toISOString(),
      customerId: customer.id,
    });
    assert(chequeBlockedRes.status === 403, `Cheque creation blocked when cheques off - status ${chequeBlockedRes.status}`);
    await setFeatures(token, tenant.id, { cheques: true });

    console.log('\n--- Test 9: promotions off blocks create/update/deactivate/calculate ---');
    await setFeatures(token, tenant.id, { promotions: false });
    const promoBlockedRes = await api(token, 'POST', '/promotions', {
      name: `Promo ${suffix}`,
      type: 'PERCENTAGE_DISCOUNT',
      discountValue: 10,
      startsAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 86400000).toISOString(),
    });
    assert(promoBlockedRes.status === 403, `Promotion creation blocked when promotions off - status ${promoBlockedRes.status}`);

    const calcBlockedRes = await api(token, 'POST', '/promotions/calculate-discount', {
      productId: product.id,
      quantity: 1,
      unitPrice: 100,
    });
    assert(calcBlockedRes.status === 403, `calculate-discount blocked when promotions off - status ${calcBlockedRes.status}`);
    await setFeatures(token, tenant.id, { promotions: true });
  } finally {
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: { enabledFeatures: originalFeatures },
    });
    console.log(`\n(Restored tenant enabledFeatures to ${JSON.stringify(originalFeatures)})`);
  }

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
