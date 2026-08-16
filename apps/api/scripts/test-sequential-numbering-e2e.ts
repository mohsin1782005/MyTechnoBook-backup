// End-to-end test for Tier 2/3 #1: gapless sequential Order/PurchaseOrder
// numbering. Covers: format + monotonic increment, numbers surviving
// void/cancel unchanged, the quotation-conversion path (a separate
// order-creation code path - see quotations.service.ts) also getting a
// real number and the subtotal invariant, cross-tenant counter isolation,
// and a concurrency check that N simultaneous checkouts produce N distinct,
// gapless numbers with no duplicates. Requires the dev server running on
// localhost:3000.
// Run with: npx ts-node scripts/test-sequential-numbering-e2e.ts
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

function extractSeq(orderNumber: string, prefix: string): number {
  const m = new RegExp(`^${prefix}-(\\d{6})$`).exec(orderNumber);
  if (!m) throw new Error(`Unexpected number format: ${orderNumber}`);
  return Number(m[1]);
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

  // A product to sell/order against.
  const product = await api(adminToken, 'POST', '/products', {
    name: `Numbering Test Product ${Date.now()}`,
    unitPrice: 20,
    branchId: branch.id,
    quantity: 1000,
  });
  assert(product.status === 201, `test product created, got ${product.status}`);

  // ---------------------------------------------------------------
  console.log('\n--- 1. Order numbers are sequential, formatted, and monotonic ---');
  const before = await prisma.tenant.findUnique({ where: { id: tenant.id }, select: { nextOrderNumber: true } });
  const orderA = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CASH',
    items: [{ productId: product.data.id, quantity: 1, unitPrice: 20 }],
  });
  const orderB = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CASH',
    items: [{ productId: product.data.id, quantity: 1, unitPrice: 20 }],
  });
  assert(orderA.status === 201 && orderB.status === 201, 'both orders created');
  assert(/^INV-\d{6}$/.test(orderA.data.orderNumber), `orderA.orderNumber matches INV-###### (got ${orderA.data.orderNumber})`);
  const seqA = extractSeq(orderA.data.orderNumber, 'INV');
  const seqB = extractSeq(orderB.data.orderNumber, 'INV');
  assert(seqA === before!.nextOrderNumber, `orderA got the expected next number (${seqA} === ${before!.nextOrderNumber})`);
  assert(seqB === seqA + 1, `orderB is exactly one more than orderA (${seqB} === ${seqA + 1})`);

  // ---------------------------------------------------------------
  console.log('\n--- 2. Voiding an order does not change or free its number ---');
  const voidRes = await api(adminToken, 'POST', `/orders/${orderA.data.id}/void`, { reason: 'numbering test' });
  assert(voidRes.status === 201 || voidRes.status === 200, `void succeeded, got ${voidRes.status}`);
  const orderAAfterVoid = await prisma.order.findUnique({ where: { id: orderA.data.id } });
  assert(orderAAfterVoid?.orderNumber === orderA.data.orderNumber, 'voided order kept its original orderNumber');
  const orderC = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CASH',
    items: [{ productId: product.data.id, quantity: 1, unitPrice: 20 }],
  });
  const seqC = extractSeq(orderC.data.orderNumber, 'INV');
  assert(seqC === seqB + 1, `next order after a void continues the sequence, not reusing the voided number (${seqC} === ${seqB + 1})`);

  // ---------------------------------------------------------------
  console.log('\n--- 3. Purchase order numbers are sequential and survive cancel ---');
  const poBefore = await prisma.tenant.findUnique({ where: { id: tenant.id }, select: { nextPoNumber: true } });
  const poA = await api(adminToken, 'POST', '/purchase-orders', {
    branchId: branch.id, supplierId: supplier.id,
    items: [{ productId: product.data.id, quantity: 5, unitCost: 10 }],
  });
  const poB = await api(adminToken, 'POST', '/purchase-orders', {
    branchId: branch.id, supplierId: supplier.id,
    items: [{ productId: product.data.id, quantity: 5, unitCost: 10 }],
  });
  assert(poA.status === 201 && poB.status === 201, 'both purchase orders created');
  assert(/^PO-\d{6}$/.test(poA.data.poNumber), `poA.poNumber matches PO-###### (got ${poA.data.poNumber})`);
  const poSeqA = extractSeq(poA.data.poNumber, 'PO');
  const poSeqB = extractSeq(poB.data.poNumber, 'PO');
  assert(poSeqA === poBefore!.nextPoNumber, `poA got the expected next number (${poSeqA} === ${poBefore!.nextPoNumber})`);
  assert(poSeqB === poSeqA + 1, `poB is exactly one more than poA (${poSeqB} === ${poSeqA + 1})`);

  const cancelPo = await api(adminToken, 'POST', `/purchase-orders/${poA.data.id}/cancel`);
  assert(cancelPo.status === 201 || cancelPo.status === 200, `PO cancel succeeded, got ${cancelPo.status}`);
  const poAAfterCancel = await prisma.purchaseOrder.findUnique({ where: { id: poA.data.id } });
  assert(poAAfterCancel?.poNumber === poA.data.poNumber, 'cancelled PO kept its original poNumber');
  const poC = await api(adminToken, 'POST', '/purchase-orders', {
    branchId: branch.id, supplierId: supplier.id,
    items: [{ productId: product.data.id, quantity: 1, unitCost: 10 }],
  });
  const poSeqC = extractSeq(poC.data.poNumber, 'PO');
  assert(poSeqC === poSeqB + 1, `next PO after a cancel continues the sequence, not reusing the cancelled number (${poSeqC} === ${poSeqB + 1})`);

  // ---------------------------------------------------------------
  console.log('\n--- 4. Quotation-conversion path (separate code path) also assigns a real number ---');
  const quotation = await api(adminToken, 'POST', '/quotations', {
    branchId: branch.id,
    items: [{ productId: product.data.id, quantity: 2, unitPrice: 20 }],
  });
  assert(quotation.status === 201, `quotation created, got ${quotation.status}`);
  const convertBefore = await prisma.tenant.findUnique({ where: { id: tenant.id }, select: { nextOrderNumber: true } });
  const converted = await api(adminToken, 'POST', `/quotations/${quotation.data.id}/convert`, {
    tillId: till.id, paymentMethod: 'CASH',
  });
  assert(converted.status === 201, `conversion succeeded, got ${converted.status}`);
  assert(
    /^INV-\d{6}$/.test(converted.data.orderNumber),
    `converted order got a real number too, not null (got ${converted.data.orderNumber})`,
  );
  const convertedSeq = extractSeq(converted.data.orderNumber, 'INV');
  assert(convertedSeq === convertBefore!.nextOrderNumber, 'converted order used the next number in the same tenant sequence');
  assert(
    Number(converted.data.subtotal) === Number(converted.data.totalAmount) &&
      Number(converted.data.taxAmount) === 0,
    `converted order's subtotal+taxAmount=totalAmount invariant holds (subtotal=${converted.data.subtotal}, taxAmount=${converted.data.taxAmount}, totalAmount=${converted.data.totalAmount})`,
  );

  // ---------------------------------------------------------------
  console.log('\n--- 5. Cross-tenant isolation: a second tenant\'s sequence is independent ---');
  const tenant2 = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE', trialEndsAt: null, id: { not: tenant.id } },
    orderBy: { createdAt: 'asc' },
  });
  if (tenant2) {
    const admin2 = await prisma.user.findFirst({ where: { tenantId: tenant2.id, role: 'ADMIN', isActive: true } });
    const branch2 = await prisma.branch.findFirst({ where: { tenantId: tenant2.id } });
    const till2 = branch2 ? await prisma.till.findFirst({ where: { branchId: branch2.id } }) : null;
    if (admin2 && branch2 && till2) {
      const admin2Token = mint(admin2.id, admin2.email, 'ADMIN', tenant2.id);
      const product2 = await api(admin2Token, 'POST', '/products', {
        name: `Numbering Test Product T2 ${Date.now()}`,
        unitPrice: 20, branchId: branch2.id, quantity: 100,
      });
      const t2Before = await prisma.tenant.findUnique({ where: { id: tenant2.id }, select: { nextOrderNumber: true } });
      const order2 = await api(admin2Token, 'POST', '/orders', {
        branchId: branch2.id, tillId: till2.id, paymentMethod: 'CASH',
        items: [{ productId: product2.data.id, quantity: 1, unitPrice: 20 }],
      });
      assert(order2.status === 201, `second tenant's order created, got ${order2.status}`);
      const t2Seq = extractSeq(order2.data.orderNumber, 'INV');
      assert(
        t2Seq === t2Before!.nextOrderNumber,
        `second tenant's sequence advanced independently of tenant 1's (${t2Seq} === ${t2Before!.nextOrderNumber}, unrelated to tenant 1's ${seqC})`,
      );
    } else {
      console.log('  SKIP: second tenant missing admin/branch/till fixture.');
    }
  } else {
    console.log('  SKIP: no second full-access ACTIVE tenant available in this DB.');
  }

  // ---------------------------------------------------------------
  console.log('\n--- 6. Concurrency: N simultaneous checkouts get N distinct, gapless numbers ---');
  // Deliberately N DISTINCT products (not all hitting the same product's
  // BranchInventory row) - isolates contention on the NEW tenant-counter
  // row (this feature's own concern) from the PRE-EXISTING, unrelated
  // contention every checkout system already has when many concurrent
  // sales hit the very same product's stock row. Mixing the two would
  // make a numbering-specific regression indistinguishable from a
  // pre-existing limitation this task didn't introduce and isn't scoped
  // to fix.
  const N = 10;
  const concurrentProducts = await Promise.all(
    Array.from({ length: N }, (_, i) =>
      api(adminToken, 'POST', '/products', {
        name: `Numbering Concurrency Product ${i} ${Date.now()}`,
        unitPrice: 20, branchId: branch.id, quantity: 100,
      }),
    ),
  );
  assert(concurrentProducts.every((p) => p.status === 201), `all ${N} distinct concurrency-test products created`);
  const concurrentBefore = await prisma.tenant.findUnique({ where: { id: tenant.id }, select: { nextOrderNumber: true } });
  const results = await Promise.all(
    concurrentProducts.map((p) =>
      api(adminToken, 'POST', '/orders', {
        branchId: branch.id, tillId: till.id, paymentMethod: 'CASH',
        items: [{ productId: p.data.id, quantity: 1, unitPrice: 20 }],
      }),
    ),
  );
  const allCreated = results.every((r) => r.status === 201);
  if (!allCreated) {
    for (const r of results) {
      if (r.status !== 201) console.log('    non-201 result:', r.status, JSON.stringify(r.data));
    }
  }
  assert(allCreated, `all ${N} concurrent orders created successfully`);
  const seqs = results
    .filter((r) => r.status === 201)
    .map((r) => extractSeq(r.data.orderNumber, 'INV'))
    .sort((a, b) => a - b);
  const uniqueSeqs = new Set(seqs);
  assert(uniqueSeqs.size === N, `all ${N} assigned numbers are distinct (got ${uniqueSeqs.size} unique)`);
  const expectedRange = Array.from({ length: N }, (_, i) => concurrentBefore!.nextOrderNumber + i);
  assert(
    JSON.stringify(seqs) === JSON.stringify(expectedRange),
    `the ${N} numbers form a gapless consecutive run starting at ${concurrentBefore!.nextOrderNumber} (got [${seqs[0]}..${seqs[seqs.length - 1]}])`,
  );

  // ---------------------------------------------------------------
  console.log('\n--- 7. Failed order creation does not consume a number (transaction rollback) ---');
  const failBefore = await prisma.tenant.findUnique({ where: { id: tenant.id }, select: { nextOrderNumber: true } });
  const overSell = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CASH',
    items: [{ productId: product.data.id, quantity: 999999, unitPrice: 20 }],
  });
  assert(overSell.status === 400, `insufficient-stock order rejected, got ${overSell.status}`);
  const failAfter = await prisma.tenant.findUnique({ where: { id: tenant.id }, select: { nextOrderNumber: true } });
  assert(
    failAfter!.nextOrderNumber === failBefore!.nextOrderNumber,
    `counter unchanged after a failed order (${failAfter!.nextOrderNumber} === ${failBefore!.nextOrderNumber}) - no gap created`,
  );
  const orderAfterFail = await api(adminToken, 'POST', '/orders', {
    branchId: branch.id, tillId: till.id, paymentMethod: 'CASH',
    items: [{ productId: product.data.id, quantity: 1, unitPrice: 20 }],
  });
  const seqAfterFail = extractSeq(orderAfterFail.data.orderNumber, 'INV');
  assert(
    seqAfterFail === failBefore!.nextOrderNumber,
    `the next real order reuses the number the failed attempt never consumed (${seqAfterFail} === ${failBefore!.nextOrderNumber})`,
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
