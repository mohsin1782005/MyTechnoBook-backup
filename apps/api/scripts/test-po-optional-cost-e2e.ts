// End-to-end test for Section 4.5: PurchaseOrderItem cost is optional at
// creation time; receiving blocks until every line has a resolved cost
// (confirmed decision - see ROADMAP-PHASE2-CLIENT-REQUESTS.md 4.5).
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-po-optional-cost-e2e.ts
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
  console.log('=== Purchase Order optional cost at creation (4.5) - end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE' },
    include: { branches: true },
  });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const branch = tenant.branches[0];
  if (!branch) throw new Error('Need a branch for this test');

  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');
  const adminToken = tokenFor(adminUser, tenant.id);

  const suffix = Date.now();

  const supplier = await prisma.supplier.create({
    data: { tenantId: tenant.id, name: `PO Cost Test Supplier ${suffix}` },
  });
  const productKnown = await prisma.product.create({
    data: { tenantId: tenant.id, name: `PO Cost Test Product Known ${suffix}`, unitPrice: 50 },
  });
  const productBlank = await prisma.product.create({
    data: { tenantId: tenant.id, name: `PO Cost Test Product Blank ${suffix}`, unitPrice: 80 },
  });

  console.log('\n1. Create a PO with one line costed and one line left blank:');
  const created = await api(adminToken, 'POST', '/purchase-orders', {
    branchId: branch.id,
    supplierId: supplier.id,
    items: [
      { productId: productKnown.id, quantity: 2, unitCost: 10 },
      { productId: productBlank.id, quantity: 3 }, // unitCost omitted entirely
    ],
  });
  assert(created.status === 201 || created.status === 200, `PO created (got ${created.status})`);
  const knownItem = created.json.items.find((it: any) => it.productId === productKnown.id);
  const blankItem = created.json.items.find((it: any) => it.productId === productBlank.id);
  assert(Number(knownItem.unitCost) === 10, `known-cost line stored (got ${knownItem.unitCost})`);
  assert(blankItem.unitCost === null, `blank-cost line stored as null (got ${blankItem.unitCost})`);
  assert(blankItem.subtotal === null, `blank-cost line's subtotal is also null (got ${blankItem.subtotal})`);
  assert(
    Number(created.json.totalAmount) === 20,
    `totalAmount only counts the known line - 2*10=20 (got ${created.json.totalAmount})`,
  );

  console.log('\n2. Send it:');
  const sent = await api(adminToken, 'POST', `/purchase-orders/${created.json.id}/send`);
  assert(sent.status === 201 || sent.status === 200, `PO sent (got ${sent.status})`);

  console.log('\n3. Receiving WITHOUT resolving the blank cost is rejected:');
  const blockedReceive = await api(adminToken, 'POST', `/purchase-orders/${created.json.id}/receive`);
  assert(blockedReceive.status === 400, `receive rejected with 400 (got ${blockedReceive.status})`);

  console.log('\n4. Receiving WITH a costOverride for the blank line succeeds:');
  const receive = await api(adminToken, 'POST', `/purchase-orders/${created.json.id}/receive`, {
    costOverrides: [{ itemId: blankItem.id, unitCost: 15 }],
  });
  assert(receive.status === 201 || receive.status === 200, `receive succeeds (got ${receive.status}: ${JSON.stringify(receive.json)})`);
  assert(receive.json?.status === 'RECEIVED', `PO status is RECEIVED (got ${receive.json?.status})`);
  assert(
    Number(receive.json?.totalAmount) === 20 + 3 * 15,
    `totalAmount recalculated with the resolved cost - 20 + 45 = 65 (got ${receive.json?.totalAmount})`,
  );

  console.log('\n5. The blank line now has its cost persisted (DB check):');
  const persistedItem = await prisma.purchaseOrderItem.findUnique({ where: { id: blankItem.id } });
  assert(Number(persistedItem?.unitCost) === 15, `persisted unitCost is 15 (got ${persistedItem?.unitCost})`);
  assert(Number(persistedItem?.subtotal) === 45, `persisted subtotal is 3*15=45 (got ${persistedItem?.subtotal})`);

  console.log('\n6. Supplier ledger reflects the full resolved total, not the stale partial one:');
  const ledger = await prisma.supplierLedgerEntry.findFirst({
    where: { tenantId: tenant.id, supplierId: supplier.id, purchaseOrderId: created.json.id },
  });
  assert(Number(ledger?.amount) === 65, `supplier ledger DEBIT is 65, not the stale 20 (got ${ledger?.amount})`);

  console.log('\n7. Branch inventory was incremented for both lines (regression check):');
  const invKnown = await prisma.branchInventory.findUnique({
    where: { branchId_productId: { branchId: branch.id, productId: productKnown.id } },
  });
  const invBlank = await prisma.branchInventory.findUnique({
    where: { branchId_productId: { branchId: branch.id, productId: productBlank.id } },
  });
  assert(invKnown?.quantity === 2, `known-cost line's stock incremented by 2 (got ${invKnown?.quantity})`);
  assert(invBlank?.quantity === 3, `blank-cost line's stock incremented by 3 (got ${invBlank?.quantity})`);

  console.log('\n8. A PO fully costed at creation still receives with a bodyless POST (regression check):');
  const fullyCosted = await api(adminToken, 'POST', '/purchase-orders', {
    branchId: branch.id,
    supplierId: supplier.id,
    items: [{ productId: productKnown.id, quantity: 1, unitCost: 12 }],
  });
  await api(adminToken, 'POST', `/purchase-orders/${fullyCosted.json.id}/send`);
  const fullyCostedReceive = await api(adminToken, 'POST', `/purchase-orders/${fullyCosted.json.id}/receive`);
  assert(
    fullyCostedReceive.status === 201 || fullyCostedReceive.status === 200,
    `fully-costed PO still receives with no body needed (got ${fullyCostedReceive.status})`,
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
