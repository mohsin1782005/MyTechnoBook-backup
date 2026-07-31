// End-to-end test for loyalty-at-checkout, tenant-configurable earn/redeem rates, and
// PATCH /customers/:id. Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-loyalty-checkout-e2e.ts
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

function journalDebit(lines: any[], code: string) {
  return lines
    .filter((l: any) => l.direction === 'DEBIT' && l.account.code === code)
    .reduce((s: number, l: any) => s + Number(l.amount), 0);
}

async function main() {
  console.log('=== Loyalty-at-checkout end-to-end test ===\n');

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
      name: `Loyalty Checkout Test Product ${suffix}`,
      sku: `LOYCO-${suffix}`,
      unitPrice: 100,
    },
  });
  await prisma.branchInventory.create({
    data: { tenantId: tenant.id, branchId: branch.id, productId: product.id, quantity: 100 },
  });

  // Capture the tenant's current rates so we can restore them at the end regardless of
  // pass/fail - other e2e scripts (test-loyalty-e2e.ts) assume the 0.1/$10 default.
  const originalTenant = await prisma.tenant.findUnique({
    where: { id: tenant.id },
    select: { loyaltyEarnRate: true, loyaltyRedeemRate: true },
  });
  const originalEarnRate = Number(originalTenant!.loyaltyEarnRate);
  const originalRedeemRate = Number(originalTenant!.loyaltyRedeemRate);

  try {
    console.log('\n--- Test 1: GET/PATCH tenant loyalty rates ---');
    const ratesRes = await api(token, 'GET', '/loyalty/rates');
    assert(ratesRes.status === 200, `GET /loyalty/rates - status ${ratesRes.status}`);
    assert(
      ratesRes.json.earnRate === originalEarnRate && ratesRes.json.redeemRate === originalRedeemRate,
      `Rates match DB (earn=${ratesRes.json.earnRate}, redeem=${ratesRes.json.redeemRate})`,
    );

    const badRateRes = await api(token, 'PATCH', `/admin/tenants/${tenant.id}/loyalty-rates`, {
      earnRate: 0,
      redeemRate: 0.01,
    });
    assert(badRateRes.status === 400, `Zero earnRate rejected - status ${badRateRes.status}`);

    const updateRateRes = await api(token, 'PATCH', `/admin/tenants/${tenant.id}/loyalty-rates`, {
      earnRate: 0.2, // 1 point per $5
      redeemRate: 0.02, // 50 points = $1
    });
    assert(updateRateRes.status === 200, `Update rates - status ${updateRateRes.status}`);

    const ratesAfter = await api(token, 'GET', '/loyalty/rates');
    assert(
      ratesAfter.json.earnRate === 0.2 && ratesAfter.json.redeemRate === 0.02,
      `Updated rates reflected (earn=${ratesAfter.json.earnRate}, redeem=${ratesAfter.json.redeemRate})`,
    );

    console.log('\n--- Test 2: order earns points at the new rate ---');
    const customerRes = await api(token, 'POST', '/customers', {
      name: `Loyalty Checkout Customer ${suffix}`,
    });
    const customer = customerRes.json;

    const earnOrderRes = await api(token, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      customerId: customer.id,
      items: [{ productId: product.id, quantity: 5, unitPrice: 100 }], // $500 * 0.2 = 100 points
    });
    assert(earnOrderRes.status === 201, `Earning order created - status ${earnOrderRes.status}`);

    let account = await prisma.loyaltyAccount.findUnique({ where: { customerId: customer.id } });
    assert(account?.pointsBalance === 100, `100 points earned at the 0.2 rate (got ${account?.pointsBalance})`);

    console.log('\n--- Test 3: redeem points at checkout (loyalty only) ---');
    // Redeem 30 points -> value = 30 * 0.02 = $0.60. Buy one $100 item, remainder $99.40
    // should go to the real tender (CASH / account 1000), not the full $100.
    const redeemOrderRes = await api(token, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      customerId: customer.id,
      items: [{ productId: product.id, quantity: 1, unitPrice: 100 }],
      loyaltyPointsRedeemed: 30,
    });
    assert(redeemOrderRes.status === 201, `Redemption order created - status ${redeemOrderRes.status}`);
    const redeemOrder = redeemOrderRes.json;

    account = await prisma.loyaltyAccount.findUnique({ where: { customerId: customer.id } });
    // 100 - 30 redeemed + 20 earned on this $100 purchase (100 * 0.2) = 90
    assert(account?.pointsBalance === 90, `pointsBalance is 90 after redeem(-30)+earn(+20) (got ${account?.pointsBalance})`);

    const redemptionTxn = await prisma.loyaltyTransaction.findFirst({
      where: { orderId: redeemOrder.id, points: { lt: 0 } },
    });
    assert(!!redemptionTxn, 'A negative LoyaltyTransaction is linked to the order');
    assert(redemptionTxn?.points === -30, `Redemption transaction is -30 points (got ${redemptionTxn?.points})`);

    const journal = await prisma.journalEntry.findFirst({
      where: { referenceId: redeemOrder.id, referenceType: 'ORDER' },
      include: { lines: { include: { account: true } } },
    });
    assert(!!journal, 'Journal entry exists for the redemption order');
    const cashDebit = journalDebit(journal!.lines, '1000');
    const loyaltyDebit = journalDebit(journal!.lines, '2030');
    const revenueCredit = journal!.lines
      .filter((l) => l.direction === 'CREDIT')
      .reduce((s, l) => s + Number(l.amount), 0);
    assert(Math.abs(loyaltyDebit - 0.6) < 0.001, `Loyalty Points Clearing (2030) debited $0.60 (got ${loyaltyDebit})`);
    assert(Math.abs(cashDebit - 99.4) < 0.001, `Cash (1000) debited $99.40, not the full $100 (got ${cashDebit})`);
    assert(Math.abs(revenueCredit - 100) < 0.001, `Sales Revenue credited the full $100 exactly once (got ${revenueCredit})`);
    assert(
      Math.abs(cashDebit + loyaltyDebit - revenueCredit) < 0.001,
      'Journal entry balances (debits sum to the full sale)',
    );

    console.log('\n--- Test 4: redeem points + gift card together in one order ---');
    const giftCardCode = `LOYGC${suffix}`;
    const giftCardRes = await api(token, 'POST', '/gift-cards', {
      code: giftCardCode,
      initialValue: 50,
      customerId: customer.id,
    });
    assert(giftCardRes.status === 201, `Gift card issued - status ${giftCardRes.status}`);
    const giftCard = giftCardRes.json;

    // POS redeems the gift card itself first (existing established pattern), then order
    // creation is told the amount for the accounting split - unlike loyalty, which is
    // redeemed inside order creation itself.
    const gcRedeemRes = await api(token, 'POST', `/gift-cards/${giftCard.id}/redeem`, { amount: 20 });
    assert(gcRedeemRes.status === 201, `Gift card redeemed $20 - status ${gcRedeemRes.status}`);

    // Redeem 10 points -> value = 10 * 0.02 = $0.20. Item is $100: $20 gift card + $0.20
    // loyalty + $79.80 cash should exactly cover it.
    const comboOrderRes = await api(token, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      customerId: customer.id,
      items: [{ productId: product.id, quantity: 1, unitPrice: 100 }],
      giftCardAmount: 20,
      loyaltyPointsRedeemed: 10,
    });
    assert(comboOrderRes.status === 201, `Combined gift-card + loyalty order created - status ${comboOrderRes.status}`);
    const comboOrder = comboOrderRes.json;

    const comboJournal = await prisma.journalEntry.findFirst({
      where: { referenceId: comboOrder.id, referenceType: 'ORDER' },
      include: { lines: { include: { account: true } } },
    });
    const comboCash = journalDebit(comboJournal!.lines, '1000');
    const comboGiftCard = journalDebit(comboJournal!.lines, '2020');
    const comboLoyalty = journalDebit(comboJournal!.lines, '2030');
    assert(Math.abs(comboGiftCard - 20) < 0.001, `Gift Card Clearing debited $20 (got ${comboGiftCard})`);
    assert(Math.abs(comboLoyalty - 0.2) < 0.001, `Loyalty Points Clearing debited $0.20 (got ${comboLoyalty})`);
    assert(Math.abs(comboCash - 79.8) < 0.001, `Cash debited $79.80, the true remainder (got ${comboCash})`);

    console.log('\n--- Test 5: rejections ---');
    const overRedeemAtCheckout = await api(token, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      customerId: customer.id,
      items: [{ productId: product.id, quantity: 1, unitPrice: 100 }],
      loyaltyPointsRedeemed: 100000,
    });
    assert(overRedeemAtCheckout.status === 400, `Redeeming more points than the balance is rejected - status ${overRedeemAtCheckout.status}`);

    const balanceBeforeRejected = (await prisma.loyaltyAccount.findUnique({ where: { customerId: customer.id } }))
      ?.pointsBalance;

    const overValueAtCheckout = await api(token, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      customerId: customer.id,
      // 1 point item at 100 qty so balance is sufficient, but value (60 * 0.02 = $1.20)
      // exceeds the $1 item total.
      items: [{ productId: product.id, quantity: 1, unitPrice: 1 }],
      loyaltyPointsRedeemed: 60,
    });
    assert(overValueAtCheckout.status === 400, `Redemption value exceeding the order total is rejected - status ${overValueAtCheckout.status}`);

    const balanceAfterRejected = (await prisma.loyaltyAccount.findUnique({ where: { customerId: customer.id } }))
      ?.pointsBalance;
    assert(
      balanceBeforeRejected === balanceAfterRejected,
      `Rejected redemptions leave pointsBalance unchanged (${balanceBeforeRejected} -> ${balanceAfterRejected})`,
    );

    const noCustomerRedeemRes = await api(token, 'POST', '/orders', {
      branchId: branch.id,
      tillId: till.id,
      paymentMethod: 'CASH',
      items: [{ productId: product.id, quantity: 1, unitPrice: 100 }],
      loyaltyPointsRedeemed: 5,
    });
    assert(
      noCustomerRedeemRes.status === 400,
      `Redeeming without a customerId is rejected - status ${noCustomerRedeemRes.status}`,
    );

    console.log('\n--- Test 6: PATCH /customers/:id ---');
    const patchRes = await api(token, 'PATCH', `/customers/${customer.id}`, { creditLimit: 500 });
    assert(patchRes.status === 200, `Update credit limit - status ${patchRes.status}`);
    assert(Number(patchRes.json.creditLimit) === 500, `creditLimit is 500 in response (got ${patchRes.json.creditLimit})`);

    const dbCustomerAfterPatch = await prisma.customer.findUnique({ where: { id: customer.id } });
    assert(Number(dbCustomerAfterPatch?.creditLimit) === 500, `DB creditLimit is 500 (got ${dbCustomerAfterPatch?.creditLimit})`);

    const negativeCreditRes = await api(token, 'PATCH', `/customers/${customer.id}`, { creditLimit: -10 });
    assert(negativeCreditRes.status === 400, `Negative credit limit rejected - status ${negativeCreditRes.status}`);

    const originalPhone = dbCustomerAfterPatch?.phone;
    const namePatchRes = await api(token, 'PATCH', `/customers/${customer.id}`, { name: 'Renamed Customer' });
    assert(namePatchRes.status === 200, `Partial update (name only) - status ${namePatchRes.status}`);
    const dbAfterNamePatch = await prisma.customer.findUnique({ where: { id: customer.id } });
    assert(dbAfterNamePatch?.name === 'Renamed Customer', `Name updated (got ${dbAfterNamePatch?.name})`);
    assert(dbAfterNamePatch?.phone === originalPhone, 'Phone untouched by the name-only patch (partial update)');
    assert(Number(dbAfterNamePatch?.creditLimit) === 500, 'creditLimit untouched by the name-only patch');
  } finally {
    // Restore the tenant's rates so other e2e scripts (and manual testing) see the
    // original 0.1/0.01 defaults regardless of how this run went.
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: { loyaltyEarnRate: originalEarnRate, loyaltyRedeemRate: originalRedeemRate },
    });
    console.log(`\n(Restored tenant rates to earn=${originalEarnRate}, redeem=${originalRedeemRate})`);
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
