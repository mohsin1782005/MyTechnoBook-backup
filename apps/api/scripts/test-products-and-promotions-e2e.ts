// End-to-end test for the new Product GET/PATCH endpoints, the CSV import role
// widening + tenant-scoping fix, and the new Promotions PATCH endpoint.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-products-and-promotions-e2e.ts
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

function tokenFor(userId: string, email: string, role: string, tenantId: string) {
  return jwt.sign(
    { sub: userId, email, role, tenantId },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );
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

async function uploadCsv(token: string, csvContent: string, queryTenantId?: string) {
  const form = new FormData();
  form.append('file', new Blob([csvContent], { type: 'text/csv' }), 'products.csv');
  const suffix = queryTenantId ? `?tenantId=${queryTenantId}` : '';
  const res = await fetch(`${BASE_URL}/products/import${suffix}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function waitForJob(token: string, jobId: string, maxAttempts = 20): Promise<any> {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await api(token, 'GET', `/products/import-status/${jobId}`);
    if (res.json?.status === 'completed' || res.json?.status === 'failed') {
      return res.json;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

async function main() {
  console.log('=== Products (GET/PATCH + CSV import scoping) & Promotions (PATCH) end-to-end test ===\n');

  const tenants = await prisma.tenant.findMany({ where: { status: 'ACTIVE' } });
  const tenantA = tenants.find((t) => t.name === 'Test Business') ?? tenants[0];
  const tenantB = tenants.find((t) => t.id !== tenantA.id);
  if (!tenantB) throw new Error('Need 2 ACTIVE tenants for cross-tenant isolation tests');

  const adminA = await prisma.user.findFirst({ where: { tenantId: tenantA.id, role: 'ADMIN' } });
  const adminB = await prisma.user.findFirst({ where: { tenantId: tenantB.id, role: 'ADMIN' } });
  if (!adminA || !adminB) throw new Error('Both tenants need an ADMIN user');

  const tokenA = tokenFor(adminA.id, adminA.email, 'ADMIN', tenantA.id);
  const tokenB = tokenFor(adminB.id, adminB.email, 'ADMIN', tenantB.id);
  const suffix = Date.now();

  console.log('--- Test 1: GET /products/:id ---');
  const product = await prisma.product.create({
    data: { tenantId: tenantA.id, name: `Detail Test Product ${suffix}`, sku: `DET-${suffix}`, unitPrice: 42 },
  });

  const getRes = await api(tokenA, 'GET', `/products/${product.id}`);
  assert(getRes.status === 200, `GET product by id succeeds - status ${getRes.status}`);
  assert(getRes.json?.name === product.name, `Returned product has correct name (got ${getRes.json?.name})`);

  const crossTenantGetRes = await api(tokenB, 'GET', `/products/${product.id}`);
  assert(crossTenantGetRes.status === 404, `Cross-tenant GET is rejected with 404 (got ${crossTenantGetRes.status})`);

  console.log('\n--- Test 2: PATCH /products/:id ---');
  const patchRes = await api(tokenA, 'PATCH', `/products/${product.id}`, {
    name: 'Updated Name',
    unitPrice: 99.99,
  });
  assert(patchRes.status === 200, `PATCH succeeds - status ${patchRes.status}`);

  const dbProductAfterPatch = await prisma.product.findUnique({ where: { id: product.id } });
  assert(dbProductAfterPatch?.name === 'Updated Name', `DB name updated (got ${dbProductAfterPatch?.name})`);
  assert(Number(dbProductAfterPatch?.unitPrice) === 99.99, `DB unitPrice updated (got ${dbProductAfterPatch?.unitPrice})`);

  const crossTenantPatchRes = await api(tokenB, 'PATCH', `/products/${product.id}`, { name: 'Hijacked' });
  assert(crossTenantPatchRes.status === 404, `Cross-tenant PATCH rejected with 404 (got ${crossTenantPatchRes.status})`);

  console.log('\n--- Test 3: CSV import now works for ADMIN, and is tenant-scoped regardless of query param ---');
  const csvContent = `name,sku,barcode,price,category\nCSV Import Test ${suffix},CSV-${suffix},,15.50,Test Category\n`;

  // adminA attempts to spoof tenantB's id in the query string - should be ignored, import
  // should still land in adminA's own tenant (tenantA), not tenantB.
  const importRes = await uploadCsv(tokenA, csvContent, tenantB.id);
  assert(importRes.status === 201, `CSV import as ADMIN succeeds - status ${importRes.status}`);
  const jobId = importRes.json?.jobId;

  const jobResult = await waitForJob(tokenA, jobId);
  assert(jobResult?.status === 'completed', `Import job completes - status ${jobResult?.status}`);

  const importedInTenantA = await prisma.product.findFirst({
    where: { tenantId: tenantA.id, sku: `CSV-${suffix}` },
  });
  const importedInTenantB = await prisma.product.findFirst({
    where: { tenantId: tenantB.id, sku: `CSV-${suffix}` },
  });
  assert(!!importedInTenantA, "Imported product landed in the ADMIN's OWN tenant (tenantA)");
  assert(!importedInTenantB, 'Imported product did NOT land in the spoofed tenantId (tenantB)');

  console.log('\n--- Test 4: import-status is tenant-scoped ---');
  const crossTenantStatusRes = await api(tokenB, 'GET', `/products/import-status/${jobId}`);
  assert(
    crossTenantStatusRes.json?.status === 'not found',
    `Tenant B cannot see tenant A's import job status (got ${JSON.stringify(crossTenantStatusRes.json)})`,
  );

  const sameTenantStatusRes = await api(tokenA, 'GET', `/products/import-status/${jobId}`);
  assert(
    sameTenantStatusRes.json?.status === 'completed',
    `Tenant A (job owner) can see their own job status (got ${JSON.stringify(sameTenantStatusRes.json)})`,
  );

  console.log('\n--- Test 5: PATCH /promotions/:id ---');
  const promoRes = await api(tokenA, 'POST', '/promotions', {
    name: 'Original Promo',
    type: 'PERCENTAGE_DISCOUNT',
    discountValue: 10,
    startsAt: new Date(Date.now() - 86400000).toISOString(),
    endsAt: new Date(Date.now() + 86400000 * 30).toISOString(),
  });
  const promo = promoRes.json;

  const updatePromoRes = await api(tokenA, 'PATCH', `/promotions/${promo.id}`, {
    name: 'Updated Promo',
    discountValue: 25,
  });
  assert(updatePromoRes.status === 200, `Promotion update succeeds - status ${updatePromoRes.status}`);

  const dbPromoAfterUpdate = await prisma.promotion.findUnique({ where: { id: promo.id } });
  assert(dbPromoAfterUpdate?.name === 'Updated Promo', `DB name updated (got ${dbPromoAfterUpdate?.name})`);
  assert(Number(dbPromoAfterUpdate?.discountValue) === 25, `DB discountValue updated (got ${dbPromoAfterUpdate?.discountValue})`);

  const invalidUpdateRes = await api(tokenA, 'PATCH', `/promotions/${promo.id}`, {
    startsAt: new Date(Date.now() + 86400000 * 60).toISOString(), // after existing endsAt
  });
  assert(invalidUpdateRes.status === 400, `Update making startsAt >= endsAt rejected - status ${invalidUpdateRes.status}`);

  const bogoPromoRes = await api(tokenA, 'POST', '/promotions', {
    name: 'BOGO for update test',
    type: 'BOGO',
    minQuantity: 2,
    startsAt: new Date(Date.now() - 86400000).toISOString(),
    endsAt: new Date(Date.now() + 86400000 * 30).toISOString(),
  });
  const updateBogoRes = await api(tokenA, 'PATCH', `/promotions/${bogoPromoRes.json.id}`, {
    minQuantity: 3,
  });
  assert(updateBogoRes.status === 200, `Updating a BOGO promotion (still no discountValue) succeeds - status ${updateBogoRes.status}`);

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
