// End-to-end test for Tier 2/3 #4: multi-currency CASH tendering. Covers:
// setting/updating a rate, checkout in an alt currency snapshotting the
// right fields while totalAmount/subtotal/taxAmount/journal entries stay
// entirely in base currency, rejecting an unconfigured/deactivated
// currency, rejecting a non-CASH tender, and confirming a completely
// ordinary same-currency sale is byte-identical to before this build
// (all three new fields null). Requires the dev server running on
// localhost:3000.
// Run with: npx ts-node scripts/test-multi-currency-e2e.ts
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

function mint(userId: string, email: string, role: string, tenantId: string | null) {
  return jwt.sign({ sub: userId, email, role, tenantId }, process.env.JWT_SECRET as string, {
    expiresIn: '1h',
  });
}

async function api(token: string | null, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function main() {
  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE', trialEndsAt: null },
    orderBy: { createdAt: 'asc' },
  });
  if (!tenant) throw new Error('No full-access ACTIVE tenant found to test against.');
  const admin = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN', isActive: true } });
  const branch = await prisma.branch.findFirst({ where: { tenantId: tenant.id } });
  if (!admin || !branch) throw new Error('Tenant is missing an admin/branch fixture.');
  const till = await prisma.till.findFirst({ where: { branchId: branch.id } });
  if (!till) throw new Error('Branch has no till fixture.');

  console.log(`Using tenant: ${tenant.name} (base currency: ${tenant.currency})\n`);
  const adminToken = mint(admin.id, admin.email, 'ADMIN', tenant.id);

  const product = await api(adminToken, 'POST', '/products', {
    name: `Multi-Currency Test Product ${Date.now()}`,
    unitPrice: 20, branchId: branch.id, quantity: 100,
  });
  assert(product.status === 201, `test product created, got ${product.status}`);

  // Pick an alt currency guaranteed different from the tenant's own base currency.
  const altCurrency = tenant.currency === 'ZWL' ? 'ZAR' : 'ZWL';

  // ---------------------------------------------------------------
  console.log('\n--- 1. Setting a rate rejects the tenant\'s own base currency ---');
  const selfRate = await api(adminToken, 'POST', '/currency-rates', {
    currencyCode: tenant.currency, rateToBase: 1,
  });
  assert(selfRate.status === 400, `setting a rate for the base currency itself rejected, got ${selfRate.status}`);

  // ---------------------------------------------------------------
  console.log('\n--- 2. Checkout in an unconfigured currency is rejected ---');
  const unconfigured = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CASH', tenderedCurrency: altCurrency,
    items: [{ productId: product.data.id, quantity: 1, unitPrice: 20 }],
  });
  assert(unconfigured.status === 400, `checkout in an unconfigured currency rejected, got ${unconfigured.status}`);

  // ---------------------------------------------------------------
  console.log('\n--- 3. Set a rate, then checkout in that currency ---');
  const rateSet = await api(adminToken, 'POST', '/currency-rates', {
    currencyCode: altCurrency, rateToBase: 13500,
  });
  assert(rateSet.status === 201, `rate set, got ${rateSet.status}`);
  assert(rateSet.data.currencyCode === altCurrency, 'stored currencyCode matches');
  assert(Number(rateSet.data.rateToBase) === 13500, `stored rateToBase matches (got ${rateSet.data.rateToBase})`);

  const listedRates = await api(adminToken, 'GET', '/currency-rates?activeOnly=true');
  assert(
    listedRates.data.some((r: any) => r.currencyCode === altCurrency && r.isActive),
    'the new rate appears in the active-only list',
  );

  const altOrder = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CASH', tenderedCurrency: altCurrency,
    items: [{ productId: product.data.id, quantity: 1, unitPrice: 20 }],
  });
  assert(altOrder.status === 201, `checkout in the configured alt currency succeeds, got ${altOrder.status}`);
  assert(altOrder.data.tenderedCurrency === altCurrency, `order.tenderedCurrency stored (got ${altOrder.data.tenderedCurrency})`);
  assert(Number(altOrder.data.exchangeRateUsed) === 13500, `order.exchangeRateUsed snapshotted (got ${altOrder.data.exchangeRateUsed})`);
  assert(
    Number(altOrder.data.tenderedAmountInCurrency) === 270000,
    `order.tenderedAmountInCurrency = totalAmount(20) * rate(13500) = 270000 (got ${altOrder.data.tenderedAmountInCurrency})`,
  );
  assert(
    Number(altOrder.data.totalAmount) === 20 && Number(altOrder.data.subtotal) === 20,
    `totalAmount/subtotal stay in BASE currency, untouched by the alt-currency tender (got total=${altOrder.data.totalAmount}, subtotal=${altOrder.data.subtotal})`,
  );

  const journalForAltOrder = await prisma.journalEntry.findFirst({
    where: { referenceType: 'ORDER', referenceId: altOrder.data.id },
    include: { lines: { include: { account: true } } },
  });
  assert(!!journalForAltOrder, 'journal entry exists for the alt-currency order');
  const debitLine = journalForAltOrder!.lines.find((l) => l.direction === 'DEBIT');
  assert(
    Number(debitLine?.amount) === 20,
    `journal entry's Cash debit is still 20 in BASE currency, not 270000 (got ${debitLine?.amount}) - the ledger never operates in the alt currency`,
  );

  // ---------------------------------------------------------------
  console.log('\n--- 4. Updating the rate only affects future sales, not the snapshot above ---');
  const rateUpdate = await api(adminToken, 'POST', '/currency-rates', {
    currencyCode: altCurrency, rateToBase: 15000,
  });
  assert(rateUpdate.status === 201, `rate updated (upsert), got ${rateUpdate.status}`);
  assert(Number(rateUpdate.data.rateToBase) === 15000, 'new rate stored');

  const staleOrderReread = await prisma.order.findUnique({ where: { id: altOrder.data.id } });
  assert(
    Number(staleOrderReread!.exchangeRateUsed) === 13500,
    `the EARLIER order's snapshotted rate is untouched by the later rate change (still 13500, got ${staleOrderReread!.exchangeRateUsed})`,
  );

  const newAltOrder = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CASH', tenderedCurrency: altCurrency,
    items: [{ productId: product.data.id, quantity: 1, unitPrice: 20 }],
  });
  assert(
    Number(newAltOrder.data.exchangeRateUsed) === 15000,
    `a NEW order uses the updated rate (got ${newAltOrder.data.exchangeRateUsed})`,
  );

  // ---------------------------------------------------------------
  console.log('\n--- 5. Deactivating the rate blocks future alt-currency checkout ---');
  const deactivate = await api(adminToken, 'PATCH', `/currency-rates/${rateSet.data.id}`, { isActive: false });
  assert(deactivate.status === 200 && deactivate.data.isActive === false, `rate deactivated, got ${deactivate.status}`);
  const blockedAfterDeactivate = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CASH', tenderedCurrency: altCurrency,
    items: [{ productId: product.data.id, quantity: 1, unitPrice: 20 }],
  });
  assert(blockedAfterDeactivate.status === 400, `checkout in the now-deactivated currency rejected, got ${blockedAfterDeactivate.status}`);

  // Reactivate so this tenant's config is left in a sane state for anyone testing manually.
  await api(adminToken, 'PATCH', `/currency-rates/${rateSet.data.id}`, { isActive: true });

  // ---------------------------------------------------------------
  console.log('\n--- 6. A tendered currency can only be set for CASH ---');
  const cardWithCurrency = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CARD', tenderedCurrency: altCurrency,
    items: [{ productId: product.data.id, quantity: 1, unitPrice: 20 }],
  });
  assert(cardWithCurrency.status === 400, `CARD payment with a tenderedCurrency rejected, got ${cardWithCurrency.status}`);

  // ---------------------------------------------------------------
  console.log('\n--- 7. An ordinary same-currency sale is completely unaffected (all three fields null) ---');
  const ordinaryOrder = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CASH',
    items: [{ productId: product.data.id, quantity: 1, unitPrice: 20 }],
  });
  assert(ordinaryOrder.status === 201, `ordinary sale succeeds, got ${ordinaryOrder.status}`);
  assert(
    ordinaryOrder.data.tenderedCurrency === null &&
      ordinaryOrder.data.exchangeRateUsed === null &&
      ordinaryOrder.data.tenderedAmountInCurrency === null,
    `all three new fields are null for a same-currency sale (got tenderedCurrency=${ordinaryOrder.data.tenderedCurrency}, exchangeRateUsed=${ordinaryOrder.data.exchangeRateUsed}, tenderedAmountInCurrency=${ordinaryOrder.data.tenderedAmountInCurrency})`,
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main()
  .catch((e) => {
    console.error('Script error:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
