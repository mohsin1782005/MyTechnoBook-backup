// End-to-end test for Product Serial Numbers. Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-product-serials-e2e.ts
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
  console.log('=== Product Serial Numbers end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE' },
    include: { branches: { include: { tills: true } } },
  });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const branchA = tenant.branches.find((b) => b.tills.length > 0) ?? tenant.branches[0];
  const branchB = tenant.branches.find((b) => b.id !== branchA.id) ?? branchA;
  let till = branchA.tills[0];
  if (!till) till = await prisma.till.create({ data: { tenantId: tenant.id, branchId: branchA.id, label: 'Test Till' } });
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');

  const token = jwt.sign(
    { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );

  const suffix = Date.now();
  const product = await prisma.product.create({
    data: { tenantId: tenant.id, name: `Serial Test Product ${suffix}`, sku: `SER-${suffix}`, unitPrice: 500 },
  });
  await prisma.branchInventory.create({
    data: { tenantId: tenant.id, branchId: branchA.id, productId: product.id, quantity: 10 },
  });

  console.log('--- Test 1: register + duplicate rejection ---');
  const serialNumber = `SN-${suffix}`;
  const registerRes = await api(token, 'POST', '/product-serials', {
    productId: product.id,
    branchId: branchA.id,
    serialNumber,
  });
  assert(registerRes.status === 201, `Serial registered - status ${registerRes.status}`);
  const serial = registerRes.json;

  const dbSerial = await prisma.productSerial.findUnique({ where: { id: serial.id } });
  assert(dbSerial?.status === 'IN_STOCK', `DB status is IN_STOCK (got ${dbSerial?.status})`);

  const dupRes = await api(token, 'POST', '/product-serials', {
    productId: product.id,
    branchId: branchA.id,
    serialNumber,
  });
  assert(dupRes.status === 409, `Duplicate serial number rejected - status ${dupRes.status}`);

  console.log('\n--- Test 2: sell then double-sell rejection ---');
  const orderRes = await api(token, 'POST', '/orders', {
    branchId: branchA.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 500 }],
  });
  const order = orderRes.json;

  const sellRes = await api(token, 'POST', `/product-serials/${serial.id}/sell`, { orderId: order.id });
  assert(sellRes.status === 201, `Sell succeeds - status ${sellRes.status}`);

  const dbSerialAfterSell = await prisma.productSerial.findUnique({ where: { id: serial.id } });
  assert(dbSerialAfterSell?.status === 'SOLD', `DB status is SOLD (got ${dbSerialAfterSell?.status})`);
  assert(dbSerialAfterSell?.orderId === order.id, 'DB orderId links to the correct order');

  const doubleSellRes = await api(token, 'POST', `/product-serials/${serial.id}/sell`, { orderId: order.id });
  assert(doubleSellRes.status === 400, `Selling an already-SOLD serial rejected - status ${doubleSellRes.status}`);

  console.log('\n--- Test 3: return, then transfer between branches ---');
  const returnRes = await api(token, 'POST', `/product-serials/${serial.id}/return`);
  assert(returnRes.status === 201, `Return succeeds - status ${returnRes.status}`);

  const dbSerialAfterReturn = await prisma.productSerial.findUnique({ where: { id: serial.id } });
  assert(dbSerialAfterReturn?.status === 'RETURNED', `DB status is RETURNED (got ${dbSerialAfterReturn?.status})`);

  const transferAfterReturnRes = await api(token, 'POST', `/product-serials/${serial.id}/transfer`, { toBranchId: branchB.id });
  assert(transferAfterReturnRes.status === 400, `Transferring a RETURNED (non-IN_STOCK) serial rejected - status ${transferAfterReturnRes.status}`);

  const serial2Res = await api(token, 'POST', '/product-serials', {
    productId: product.id,
    branchId: branchA.id,
    serialNumber: `SN2-${suffix}`,
  });
  const serial2 = serial2Res.json;

  const transferRes = await api(token, 'POST', `/product-serials/${serial2.id}/transfer`, { toBranchId: branchB.id });
  assert(transferRes.status === 201, `Transfer of IN_STOCK serial succeeds - status ${transferRes.status}`);

  const dbSerial2AfterTransfer = await prisma.productSerial.findUnique({ where: { id: serial2.id } });
  assert(dbSerial2AfterTransfer?.branchId === branchB.id, `DB branchId updated to destination branch (got ${dbSerial2AfterTransfer?.branchId})`);
  assert(dbSerial2AfterTransfer?.status === 'IN_STOCK', `DB status remains IN_STOCK after transfer (got ${dbSerial2AfterTransfer?.status})`);

  console.log('\n--- Test 4: restock a RETURNED serial back to IN_STOCK ---');
  const restockNonReturnedRes = await api(token, 'POST', `/product-serials/${serial2.id}/restock`, {});
  assert(restockNonReturnedRes.status === 400, `Restocking a non-RETURNED (IN_STOCK) serial rejected - status ${restockNonReturnedRes.status}`);

  const restockRes = await api(token, 'POST', `/product-serials/${serial.id}/restock`, { branchId: branchB.id });
  assert(restockRes.status === 201, `Restock of RETURNED serial succeeds - status ${restockRes.status}`);

  const dbSerialAfterRestock = await prisma.productSerial.findUnique({ where: { id: serial.id } });
  assert(dbSerialAfterRestock?.status === 'IN_STOCK', `DB status is IN_STOCK after restock (got ${dbSerialAfterRestock?.status})`);
  assert(dbSerialAfterRestock?.branchId === branchB.id, `DB branchId moved to the specified branch (got ${dbSerialAfterRestock?.branchId})`);
  assert(dbSerialAfterRestock?.orderId === null, `DB orderId cleared after restock (got ${dbSerialAfterRestock?.orderId})`);

  const order2Res = await api(token, 'POST', '/orders', {
    branchId: branchB.id,
    tillId: till.id,
    paymentMethod: 'CASH',
    items: [{ productId: product.id, quantity: 1, unitPrice: 500 }],
  });
  const sellAfterRestockRes = await api(token, 'POST', `/product-serials/${serial.id}/sell`, { orderId: order2Res.json.id });
  assert(sellAfterRestockRes.status === 201, `Restocked serial can be sold again - status ${sellAfterRestockRes.status}`);

  const doubleRestockRes = await api(token, 'POST', `/product-serials/${serial.id}/restock`, {});
  assert(doubleRestockRes.status === 400, `Restocking an already-SOLD serial rejected - status ${doubleRestockRes.status}`);

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
