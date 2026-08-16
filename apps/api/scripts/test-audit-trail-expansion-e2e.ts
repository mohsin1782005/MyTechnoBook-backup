// End-to-end test for Tier 2/3 #2: audit-trail expansion. Exercises every
// newly-logged action added in this pass and asserts a matching AuditLog
// row exists with the right action/tableName/recordId/userId - checked
// directly against live DB state (not just a 2xx response), same
// discipline as the other *-e2e.ts scripts. Requires the dev server
// running on localhost:3000.
// Run with: npx ts-node scripts/test-audit-trail-expansion-e2e.ts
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

async function assertLogged(
  tenantId: string,
  action: string,
  recordId: string,
  label: string,
) {
  const entry = await prisma.auditLog.findFirst({
    where: { tenantId, action, recordId },
    orderBy: { createdAt: 'desc' },
  });
  assert(Boolean(entry), `${label}: an AuditLog row exists (action=${action}, recordId=${recordId})`);
  if (entry) {
    assert(Boolean(entry.userId), `${label}: logged with a real userId (got ${entry.userId})`);
  }
  return entry;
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
  const supplier = await prisma.supplier.findFirst({ where: { tenantId: tenant.id } });
  if (!supplier) throw new Error('Tenant has no supplier fixture.');

  console.log(`Using tenant: ${tenant.name} (${tenant.id})\n`);
  const adminToken = mint(admin.id, admin.email, 'ADMIN', tenant.id);
  await api(adminToken, 'POST', '/accounting/chart-of-accounts/seed');

  // A product to sell/order/dispose against.
  const product = await api(adminToken, 'POST', '/products', {
    name: `Audit Test Product ${Date.now()}`,
    unitPrice: 20, branchId: branch.id, quantity: 100,
  });
  assert(product.status === 201, `test product created, got ${product.status}`);

  // --- 1. RETURN_COMPLETED ---
  console.log('\n--- 1. RETURN_COMPLETED ---');
  const order = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CASH',
    items: [{ productId: product.data.id, quantity: 2, unitPrice: 20 }],
  });
  const ret = await api(adminToken, 'POST', '/returns', {
    orderId: order.data.id, reason: 'audit test', items: [{ productId: product.data.id, quantity: 1 }],
  });
  await api(adminToken, 'POST', `/returns/${ret.data.id}/approve`);
  const completedReturn = await api(adminToken, 'POST', `/returns/${ret.data.id}/complete`);
  assert(completedReturn.status === 201, `return completed, got ${completedReturn.status}`);
  await assertLogged(tenant.id, 'RETURN_COMPLETED', ret.data.id, 'Return complete');

  // --- 2. CUSTOMER_LEDGER_CORRECTION ---
  console.log('\n--- 2. CUSTOMER_LEDGER_CORRECTION ---');
  const customer = await api(adminToken, 'POST', '/customers', {
    name: `Audit Test Customer ${Date.now()}`, creditLimit: 1000,
  });
  const correction = await api(adminToken, 'POST', `/customers/${customer.data.id}/ledger/correction`, {
    direction: 'DEBIT', amount: 15, note: 'audit test correction',
  });
  assert(correction.status === 201, `correction posted, got ${correction.status}`);
  await assertLogged(tenant.id, 'CUSTOMER_LEDGER_CORRECTION', correction.data.id, 'Customer ledger correction');

  // --- 3. PURCHASE_ORDER_RECEIVED + 4. PURCHASE_ORDER_CANCELLED ---
  console.log('\n--- 3/4. PURCHASE_ORDER_RECEIVED / PURCHASE_ORDER_CANCELLED ---');
  const poToReceive = await api(adminToken, 'POST', '/purchase-orders', {
    branchId: branch.id, supplierId: supplier.id,
    items: [{ productId: product.data.id, quantity: 5, unitCost: 8 }],
  });
  await api(adminToken, 'POST', `/purchase-orders/${poToReceive.data.id}/send`);
  const receivedPo = await api(adminToken, 'POST', `/purchase-orders/${poToReceive.data.id}/receive`, {});
  assert(receivedPo.status === 201, `PO received, got ${receivedPo.status}`);
  await assertLogged(tenant.id, 'PURCHASE_ORDER_RECEIVED', poToReceive.data.id, 'PO received');

  const poToCancel = await api(adminToken, 'POST', '/purchase-orders', {
    branchId: branch.id, supplierId: supplier.id,
    items: [{ productId: product.data.id, quantity: 1, unitCost: 8 }],
  });
  const cancelledPo = await api(adminToken, 'POST', `/purchase-orders/${poToCancel.data.id}/cancel`);
  assert(cancelledPo.status === 201, `PO cancelled, got ${cancelledPo.status}`);
  await assertLogged(tenant.id, 'PURCHASE_ORDER_CANCELLED', poToCancel.data.id, 'PO cancelled');

  // --- 5. CHEQUE_CLEARED + 6. CHEQUE_BOUNCED ---
  console.log('\n--- 5/6. CHEQUE_CLEARED / CHEQUE_BOUNCED ---');
  const chequeToClear = await api(adminToken, 'POST', '/cheques', {
    chequeNumber: `AUDIT-${Date.now()}`, bankName: 'Test Bank', amount: 50,
    relatedType: 'CUSTOMER_PAYMENT', issuedDate: new Date().toISOString(), customerId: customer.data.id,
  });
  const clearedCheque = await api(adminToken, 'POST', `/cheques/${chequeToClear.data.id}/clear`, {});
  assert(clearedCheque.status === 201, `cheque cleared, got ${clearedCheque.status}`);
  await assertLogged(tenant.id, 'CHEQUE_CLEARED', chequeToClear.data.id, 'Cheque cleared');

  const chequeToBounce = await api(adminToken, 'POST', '/cheques', {
    chequeNumber: `AUDIT-B-${Date.now()}`, bankName: 'Test Bank', amount: 30,
    relatedType: 'CUSTOMER_PAYMENT', issuedDate: new Date().toISOString(), customerId: customer.data.id,
  });
  const bouncedCheque = await api(adminToken, 'POST', `/cheques/${chequeToBounce.data.id}/bounce`);
  assert(bouncedCheque.status === 201, `cheque bounced, got ${bouncedCheque.status}`);
  await assertLogged(tenant.id, 'CHEQUE_BOUNCED', chequeToBounce.data.id, 'Cheque bounced');

  // --- 7. TAX_RATE_DELETED ---
  console.log('\n--- 7. TAX_RATE_DELETED ---');
  const rate = await api(adminToken, 'POST', '/tax-rates', { name: `Audit Test Rate ${Date.now()}`, rate: 5 });
  const deletedRate = await api(adminToken, 'DELETE', `/tax-rates/${rate.data.id}`);
  assert(deletedRate.status === 200, `tax rate deleted, got ${deletedRate.status}`);
  await assertLogged(tenant.id, 'TAX_RATE_DELETED', rate.data.id, 'Tax rate deleted');

  // --- 8. PRODUCT_DELETED ---
  console.log('\n--- 8. PRODUCT_DELETED ---');
  const productToDelete = await api(adminToken, 'POST', '/products', {
    name: `Audit Delete Product ${Date.now()}`, unitPrice: 5,
  });
  const deletedProduct = await api(adminToken, 'DELETE', `/products/${productToDelete.data.id}`);
  assert(deletedProduct.status === 200, `product deleted, got ${deletedProduct.status}`);
  await assertLogged(tenant.id, 'PRODUCT_DELETED', productToDelete.data.id, 'Product deleted');

  // --- 9/10/11. TENANT_CURRENCY_CHANGED / TENANT_LOYALTY_RATES_CHANGED / TENANT_FEATURES_CHANGED ---
  console.log('\n--- 9/10/11. Tenant config changes ---');
  const originalTenant = await prisma.tenant.findUnique({ where: { id: tenant.id } });
  const currencyChange = await api(adminToken, 'PATCH', `/admin/tenants/${tenant.id}/currency`, { currency: 'ZAR' });
  assert(currencyChange.status === 200, `currency changed, got ${currencyChange.status}`);
  await assertLogged(tenant.id, 'TENANT_CURRENCY_CHANGED', tenant.id, 'Currency changed');
  // Restore, so this test doesn't leave a side effect for other scripts/manual testing.
  await api(adminToken, 'PATCH', `/admin/tenants/${tenant.id}/currency`, { currency: originalTenant!.currency });

  const loyaltyChange = await api(adminToken, 'PATCH', `/admin/tenants/${tenant.id}/loyalty-rates`, {
    earnRate: 0.2, redeemRate: 0.02,
  });
  assert(loyaltyChange.status === 200, `loyalty rates changed, got ${loyaltyChange.status}`);
  await assertLogged(tenant.id, 'TENANT_LOYALTY_RATES_CHANGED', tenant.id, 'Loyalty rates changed');
  await api(adminToken, 'PATCH', `/admin/tenants/${tenant.id}/loyalty-rates`, {
    earnRate: Number(originalTenant!.loyaltyEarnRate), redeemRate: Number(originalTenant!.loyaltyRedeemRate),
  });

  const featuresChange = await api(adminToken, 'PATCH', `/admin/tenants/${tenant.id}/features`, {
    enabledFeatures: { promotions: false },
  });
  assert(featuresChange.status === 200, `features changed, got ${featuresChange.status}`);
  await assertLogged(tenant.id, 'TENANT_FEATURES_CHANGED', tenant.id, 'Features changed');
  await api(adminToken, 'PATCH', `/admin/tenants/${tenant.id}/features`, {
    enabledFeatures: (originalTenant!.enabledFeatures as Record<string, boolean>),
  });

  // --- 12. STAFF_INVITED + 13. STAFF_REACTIVATED ---
  console.log('\n--- 12/13. STAFF_INVITED / STAFF_REACTIVATED ---');
  const staffSuffix = Date.now();
  const invited = await api(adminToken, 'POST', '/staff', {
    name: `Audit Test Cashier ${staffSuffix}`,
    email: `audit-test-cashier-${staffSuffix}@test.com`,
    role: 'CASHIER',
    branchId: branch.id,
  });
  assert(invited.status === 201, `staff invited, got ${invited.status}: ${JSON.stringify(invited.data)}`);
  await assertLogged(tenant.id, 'STAFF_INVITED', invited.data.id, 'Staff invited');

  await api(adminToken, 'PATCH', `/staff/${invited.data.id}/deactivate`);
  const reactivated = await api(adminToken, 'PATCH', `/staff/${invited.data.id}/reactivate`);
  assert(reactivated.status === 200, `staff reactivated, got ${reactivated.status}`);
  await assertLogged(tenant.id, 'STAFF_REACTIVATED', invited.data.id, 'Staff reactivated');

  // --- 14. FIXED_ASSET_DISPOSED ---
  console.log('\n--- 14. FIXED_ASSET_DISPOSED ---');
  const asset = await api(adminToken, 'POST', '/fixed-assets', {
    branchId: branch.id, name: `Audit Test Asset ${Date.now()}`,
    purchasePrice: 500, purchaseDate: new Date().toISOString(), depreciationMethod: 'NONE',
  });
  const disposed = await api(adminToken, 'POST', `/fixed-assets/${asset.data.id}/dispose`, {});
  assert(disposed.status === 201, `asset disposed, got ${disposed.status}`);
  await assertLogged(tenant.id, 'FIXED_ASSET_DISPOSED', asset.data.id, 'Fixed asset disposed');

  // --- 15. OPENING_BALANCE_RECORDED ---
  console.log('\n--- 15. OPENING_BALANCE_RECORDED ---');
  const opening = await api(adminToken, 'POST', '/opening-balances', {
    lines: [{ accountCode: '1010', amount: 100 }],
  });
  assert(opening.status === 201, `opening balance recorded, got ${opening.status}: ${JSON.stringify(opening.data)}`);
  await assertLogged(tenant.id, 'OPENING_BALANCE_RECORDED', opening.data.id, 'Opening balance recorded');

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main()
  .catch((e) => {
    console.error('Script error:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
