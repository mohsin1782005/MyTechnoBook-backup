// End-to-end test for Units of Measure. Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-units-of-measure-e2e.ts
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
  console.log('=== Units of Measure end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' } });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');

  const token = jwt.sign(
    { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );

  const suffix = Date.now();
  const product = await prisma.product.create({
    data: { tenantId: tenant.id, name: `UoM Test Product ${suffix}`, sku: `UOM-${suffix}`, unitPrice: 10 },
  });
  console.log(`  Created test product ${product.id}`);

  const baseRes = await api(token, 'POST', '/units-of-measure', {
    productId: product.id,
    name: 'Piece',
    conversionToBase: 1,
    isBaseUnit: true,
  });
  assert(baseRes.status === 201, `Base unit created - status ${baseRes.status}`);

  const cartonRes = await api(token, 'POST', '/units-of-measure', {
    productId: product.id,
    name: 'Carton',
    conversionToBase: 24,
  });
  assert(cartonRes.status === 201, `Non-base unit created - status ${cartonRes.status}`);

  const dupBaseRes = await api(token, 'POST', '/units-of-measure', {
    productId: product.id,
    name: 'Box',
    conversionToBase: 12,
    isBaseUnit: true,
  });
  assert(dupBaseRes.status === 400, `Second base unit for same product rejected - status ${dupBaseRes.status}`);

  const dbUnits = await prisma.unitOfMeasure.findMany({ where: { productId: product.id } });
  assert(dbUnits.length === 2, `Exactly 2 units persisted in DB (got ${dbUnits.length})`);
  assert(
    dbUnits.some((u) => u.name === 'Carton' && Number(u.conversionToBase) === 24),
    'Carton unit has conversionToBase 24 in DB',
  );

  const listRes = await api(token, 'GET', `/units-of-measure?productId=${product.id}`);
  assert(listRes.status === 200 && listRes.json.length === 2, `GET list returns 2 units - status ${listRes.status}`);

  const deleteRes = await api(token, 'DELETE', `/units-of-measure/${cartonRes.json.id}`);
  assert(deleteRes.status === 200, `Delete unit succeeds - status ${deleteRes.status}`);

  const afterDelete = await prisma.unitOfMeasure.findUnique({ where: { id: cartonRes.json.id } });
  assert(afterDelete === null, 'Deleted unit no longer exists in DB');

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
