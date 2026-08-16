// End-to-end test for Tier 4 (data migration/onboarding): multi-branch CSV
// stock seeding + the "re-run against another branch" fix, the new cost
// column in product CSV import, Customer/Supplier bulk CSV import, and the
// Opening Balances computed-inventory-value reconciliation endpoint.
// Requires the dev server running (npm run start:dev) on localhost:3000.
// Run with: npx ts-node scripts/test-tier4-data-migration-e2e.ts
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

function approx(actual: unknown, expected: number, message: string, tol = 0.01) {
  assert(Math.abs(Number(actual) - expected) < tol, `${message} (got ${actual}, expected ${expected})`);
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

async function uploadCsv(token: string, path: string, csvContent: string, extraFields?: Record<string, string>) {
  const form = new FormData();
  form.append('file', new Blob([csvContent], { type: 'text/csv' }), 'upload.csv');
  if (extraFields) {
    for (const [k, v] of Object.entries(extraFields)) form.append(k, v);
  }
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

// maxAttempts * 500ms = 30s - generous headroom for the documented Upstash
// Redis latency this project already flags in CLAUDE.md ("harmless
// background noise... ignore it unless actively testing CSV import" - this
// script runs the worker 4 times per pass, so it's a real target for it).
async function waitForJob(token: string, jobId: string, maxAttempts = 60): Promise<any> {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await api(token, 'GET', `/products/import-status/${jobId}`);
    // BullMQ/Redis quirk, not an app bug: getState() can report 'completed'
    // one poll before job.returnvalue is readable back from Redis (separate
    // writes on job completion, not atomic) - keep polling a little longer
    // in that specific case rather than accepting a completed-but-resultless
    // status, which would be a false negative on the caller's assertions.
    if (res.data?.status === 'completed' && res.data?.result !== undefined) {
      return res.data;
    }
    if (res.data?.status === 'failed') {
      return res.data;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

async function main() {
  console.log('=== Tier 4 (data migration) end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({
    where: { status: 'ACTIVE', trialEndsAt: null },
    orderBy: { createdAt: 'asc' },
  });
  if (!tenant) throw new Error('No full-access ACTIVE tenant found to test against.');
  const admin = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN', isActive: true } });
  if (!admin) throw new Error('Tenant is missing an admin fixture.');
  const adminToken = mint(admin.id, admin.email, 'ADMIN', tenant.id);

  console.log(`Using tenant: ${tenant.name} (${tenant.id})\n`);

  let branches = await prisma.branch.findMany({ where: { tenantId: tenant.id }, take: 2 });
  if (branches.length < 2) {
    const needed = 2 - branches.length;
    for (let i = 0; i < needed; i++) {
      const b = await prisma.branch.create({
        data: { tenantId: tenant.id, name: `Tier4 Test Branch ${Date.now()}-${i}`, location: 'Test' },
      });
      branches.push(b);
    }
  }
  const [branch1, branch2] = branches;
  console.log(`Using branches: ${branch1.name} / ${branch2.name}\n`);

  const suffix = Date.now();
  const skuA = `T4A-${suffix}`;
  const skuB = `T4B-${suffix}`;

  // ------------------------------------------------------------------
  // 1. Multi-branch stock seeding + the re-run fix
  // ------------------------------------------------------------------
  console.log('1. Multi-branch CSV stock seeding (the re-run fix)');

  const inventoryBaseline = await api(adminToken, 'GET', '/opening-balances/computed-inventory-value');
  assert(inventoryBaseline.status === 200, `baseline computed-inventory-value loads, got ${inventoryBaseline.status}`);

  const csv = `name,sku,barcode,price,cost,category,quantity\nTier4 Product A ${suffix},${skuA},,50,10,Test,5\nTier4 Product B ${suffix},${skuB},,80,20,Test,3\n`;

  // Run 1: seed branch1.
  const run1 = await uploadCsv(adminToken, '/products/import', csv, { branchId: branch1.id });
  assert(run1.status === 201, `run 1 (branch1) upload accepted, got ${run1.status}`);
  const job1 = await waitForJob(adminToken, run1.json.jobId);
  assert(job1?.status === 'completed', `run 1 job completed, got ${job1?.status}`);
  assert(job1?.result?.processedCount === 2, `run 1 counted 2 new products (got ${job1?.result?.processedCount})`);
  assert(job1?.result?.stockUpdatedCount === 0, `run 1 has 0 stock-updated (both were brand new) (got ${job1?.result?.stockUpdatedCount})`);
  assert(job1?.result?.errorCount === 0, `run 1 had no errors (got ${job1?.result?.errorCount})`);

  const productA = await prisma.product.findFirst({ where: { tenantId: tenant.id, sku: skuA } });
  const productB = await prisma.product.findFirst({ where: { tenantId: tenant.id, sku: skuB } });
  assert(!!productA && !!productB, 'both products created');
  approx(productA?.costPrice, 10, 'Product A costPrice set from CSV cost column');
  approx(productB?.costPrice, 20, 'Product B costPrice set from CSV cost column');
  approx(productA?.unitPrice, 50, 'Product A unitPrice still set correctly alongside cost');

  const branch1StockA = await prisma.branchInventory.findUnique({
    where: { branchId_productId: { branchId: branch1.id, productId: productA!.id } },
  });
  assert(branch1StockA?.quantity === 5, `branch1 stock for A = 5 after run 1 (got ${branch1StockA?.quantity})`);

  // Run 2: SAME file, DIFFERENT branch - this is the bug that was fixed.
  // Before the fix, both rows would hit P2002 (duplicate SKU) and silently
  // skip - branch2 would end up with zero stock for either product.
  const run2 = await uploadCsv(adminToken, '/products/import', csv, { branchId: branch2.id });
  assert(run2.status === 201, `run 2 (branch2) upload accepted, got ${run2.status}`);
  const job2 = await waitForJob(adminToken, run2.json.jobId);
  assert(job2?.status === 'completed', `run 2 job completed, got ${job2?.status}`);
  // Import-summary fix: a duplicate-SKU row that only seeded existing-product
  // stock is now counted as stockUpdatedCount, NOT processedCount (new
  // products) - a run that's 100% re-seeding should show 0 new products,
  // not "0 imported" with nothing to distinguish it from a no-op.
  assert(
    job2?.result?.processedCount === 0,
    `run 2 counted 0 NEW products (both rows were duplicates) (got ${job2?.result?.processedCount})`,
  );
  assert(
    job2?.result?.stockUpdatedCount === 2,
    `run 2 counted 2 stock-updated rows via the duplicate-SKU stock-seed path (got ${job2?.result?.stockUpdatedCount}) - THE FIX`,
  );
  assert(job2?.result?.errorCount === 0, `run 2 had no errors (got ${job2?.result?.errorCount})`);

  const branch2StockA = await prisma.branchInventory.findUnique({
    where: { branchId_productId: { branchId: branch2.id, productId: productA!.id } },
  });
  const branch2StockB = await prisma.branchInventory.findUnique({
    where: { branchId_productId: { branchId: branch2.id, productId: productB!.id } },
  });
  assert(branch2StockA?.quantity === 5, `branch2 stock for A = 5 after run 2 - THE FIX (got ${branch2StockA?.quantity})`);
  assert(branch2StockB?.quantity === 3, `branch2 stock for B = 3 after run 2 - THE FIX (got ${branch2StockB?.quantity})`);

  const productCountAfterRun2 = await prisma.product.count({ where: { tenantId: tenant.id, sku: { in: [skuA, skuB] } } });
  assert(productCountAfterRun2 === 2, `still exactly 2 products after run 2 - no duplicate product rows created (got ${productCountAfterRun2})`);

  const movementsForA = await prisma.inventoryMovement.count({
    where: { tenantId: tenant.id, productId: productA!.id, branchId: branch2.id },
  });
  assert(movementsForA === 1, `an InventoryMovement was logged for branch2/product A (got ${movementsForA})`);

  // Run 3: SAME file, SAME branch as run 1 again - stock should increment,
  // not reset or duplicate (existing behavior, still correct after the fix).
  const run3 = await uploadCsv(adminToken, '/products/import', csv, { branchId: branch1.id });
  const job3 = await waitForJob(adminToken, run3.json.jobId);
  assert(job3?.status === 'completed', `run 3 job completed, got ${job3?.status}`);
  assert(job3?.result?.processedCount === 0, `run 3 counted 0 new products (got ${job3?.result?.processedCount})`);
  assert(
    job3?.result?.stockUpdatedCount === 2,
    `run 3 counted 2 stock-updated rows (the increment path, not just the create-BranchInventory path) (got ${job3?.result?.stockUpdatedCount})`,
  );
  const branch1StockAAfterRun3 = await prisma.branchInventory.findUnique({
    where: { branchId_productId: { branchId: branch1.id, productId: productA!.id } },
  });
  assert(
    branch1StockAAfterRun3?.quantity === 10,
    `branch1 stock for A incremented to 10 on run 3, not reset/duplicated (got ${branch1StockAAfterRun3?.quantity})`,
  );
  const branch1StockBAfterRun3 = await prisma.branchInventory.findUnique({
    where: { branchId_productId: { branchId: branch1.id, productId: productB!.id } },
  });
  assert(
    branch1StockBAfterRun3?.quantity === 6,
    `branch1 stock for B incremented to 6 on run 3 (3 + 3) (got ${branch1StockBAfterRun3?.quantity})`,
  );

  const productCountAfterRun3 = await prisma.product.count({ where: { tenantId: tenant.id, sku: { in: [skuA, skuB] } } });
  assert(productCountAfterRun3 === 2, `still exactly 2 products after run 3 (got ${productCountAfterRun3})`);
  console.log();

  // ------------------------------------------------------------------
  // 2. Cost column via the catalog-only (no branchId) createMany path
  // ------------------------------------------------------------------
  console.log('2. Cost column, catalog-only import path (no branchId)');
  const skuC = `T4C-${suffix}`;
  const catalogOnlyCsv = `name,sku,barcode,price,cost,category\nTier4 Product C ${suffix},${skuC},,15,7.5,Test\n`;
  const run4 = await uploadCsv(adminToken, '/products/import', catalogOnlyCsv);
  assert(run4.status === 201, `catalog-only upload accepted, got ${run4.status}`);
  const job4 = await waitForJob(adminToken, run4.json.jobId);
  assert(job4?.status === 'completed', `catalog-only job completed, got ${job4?.status}`);
  const productC = await prisma.product.findFirst({ where: { tenantId: tenant.id, sku: skuC } });
  assert(!!productC, 'Product C created via catalog-only path');
  approx(productC?.costPrice, 7.5, 'Product C costPrice set from CSV cost column on the fast bulk path too');
  console.log();

  // ------------------------------------------------------------------
  // 3. Customer CSV import
  // ------------------------------------------------------------------
  console.log('3. Customer bulk CSV import');
  // Phone numbers are suffixed too, not just name/idNumber - a re-run of
  // this script with a bare "555-0001" would otherwise find the OLDEST
  // matching customer from a previous run via findFirst()'s unspecified
  // ordering, not this run's fresh row.
  const custCsv =
    `name,phone,idNumber,address,creditLimit\n` +
    `Tier4 Customer 1 ${suffix},555-${suffix}-1,ID-${suffix}-1,1 Test St,500\n` +
    `Tier4 Customer 2 ${suffix},555-${suffix}-2,,2 Test St,\n` +
    `,555-${suffix}-3,ID-${suffix}-3,3 Test St,100\n` + // missing name - should error
    `Tier4 Customer 4 ${suffix},555-${suffix}-4,,,-50\n`; // negative creditLimit - should error

  const custImport = await uploadCsv(adminToken, '/customers/import', custCsv);
  assert(custImport.status === 201, `customer import accepted, got ${custImport.status}: ${JSON.stringify(custImport.json)}`);
  assert(custImport.json?.createdCount === 2, `2 customers created (got ${custImport.json?.createdCount})`);
  assert(custImport.json?.errorCount === 2, `2 rows errored (got ${custImport.json?.errorCount})`);
  assert(
    custImport.json?.errors?.some((e: any) => e.row === 4 && /name/i.test(e.reason)),
    `row 4 (missing name) reported with a name-related reason (got ${JSON.stringify(custImport.json?.errors)})`,
  );
  assert(
    custImport.json?.errors?.some((e: any) => e.row === 5 && /creditLimit/i.test(e.reason)),
    `row 5 (negative creditLimit) reported with a creditLimit-related reason`,
  );

  const dbCustomer1 = await prisma.customer.findFirst({ where: { tenantId: tenant.id, phone: `555-${suffix}-1` } });
  assert(!!dbCustomer1, 'customer 1 landed in the DB');
  approx(dbCustomer1?.creditLimit, 500, 'customer 1 creditLimit = 500');
  assert(dbCustomer1?.idNumber === `ID-${suffix}-1`, 'customer 1 idNumber set');

  const dbCustomer2 = await prisma.customer.findFirst({ where: { tenantId: tenant.id, phone: `555-${suffix}-2` } });
  assert(!!dbCustomer2, 'customer 2 landed in the DB');
  approx(dbCustomer2?.creditLimit, 0, 'customer 2 with blank creditLimit defaults to 0');

  const dbCustomer4 = await prisma.customer.findFirst({ where: { tenantId: tenant.id, phone: `555-${suffix}-4` } });
  assert(!dbCustomer4, 'customer 4 (negative creditLimit) was NOT created');

  // Trial gate wiring check, if a trial tenant fixture happens to exist.
  const trialTenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE', trialEndsAt: { not: null } } });
  if (trialTenant) {
    const trialAdmin = await prisma.user.findFirst({ where: { tenantId: trialTenant.id, role: 'ADMIN', isActive: true } });
    if (trialAdmin) {
      const trialToken = mint(trialAdmin.id, trialAdmin.email, 'ADMIN', trialTenant.id);
      const blocked = await uploadCsv(trialToken, '/customers/import', `name\nShould Not Land\n`);
      assert(blocked.status === 403, `customer import blocked during trial, got ${blocked.status}`);
    } else {
      console.log('  SKIP: no ADMIN fixture on a trial tenant to test trial-gating against');
    }
  } else {
    console.log('  SKIP: no trial tenant fixture found to test trial-gating against');
  }
  console.log();

  // ------------------------------------------------------------------
  // 4. Supplier CSV import
  // ------------------------------------------------------------------
  console.log('4. Supplier bulk CSV import');
  const supCsv =
    `name,phone,email,address,contactPerson,paymentTerms\n` +
    `Tier4 Supplier 1 ${suffix},555-${suffix}-101,sup1-${suffix}@test.com,1 Sup St,Alice,Net 30\n` +
    `,555-${suffix}-102,sup2-${suffix}@test.com,,,\n`; // missing name - should error

  const supImport = await uploadCsv(adminToken, '/suppliers/import', supCsv);
  assert(supImport.status === 201, `supplier import accepted, got ${supImport.status}: ${JSON.stringify(supImport.json)}`);
  assert(supImport.json?.createdCount === 1, `1 supplier created (got ${supImport.json?.createdCount})`);
  assert(supImport.json?.errorCount === 1, `1 row errored (got ${supImport.json?.errorCount})`);

  const dbSupplier1 = await prisma.supplier.findFirst({ where: { tenantId: tenant.id, phone: `555-${suffix}-101` } });
  assert(!!dbSupplier1, 'supplier 1 landed in the DB');
  assert(dbSupplier1?.contactPerson === 'Alice', 'supplier 1 contactPerson set');
  assert(dbSupplier1?.paymentTerms === 'Net 30', 'supplier 1 paymentTerms set');
  console.log();

  // ------------------------------------------------------------------
  // 5. Audit trail for both bulk imports
  // ------------------------------------------------------------------
  console.log('5. Audit trail entries for both bulk imports');
  const custAuditLog = await prisma.auditLog.findFirst({
    where: { tenantId: tenant.id, action: 'CUSTOMERS_IMPORTED', userId: admin.id },
    orderBy: { createdAt: 'desc' },
  });
  assert(!!custAuditLog, 'CUSTOMERS_IMPORTED audit entry exists');
  const supAuditLog = await prisma.auditLog.findFirst({
    where: { tenantId: tenant.id, action: 'SUPPLIERS_IMPORTED', userId: admin.id },
    orderBy: { createdAt: 'desc' },
  });
  assert(!!supAuditLog, 'SUPPLIERS_IMPORTED audit entry exists');
  console.log();

  // ------------------------------------------------------------------
  // 6. Opening Balances computed-inventory-value reconciliation
  // ------------------------------------------------------------------
  console.log('6. Opening Balances computed-inventory-value reconciliation');
  const inventoryAfter = await api(adminToken, 'GET', '/opening-balances/computed-inventory-value');
  assert(inventoryAfter.status === 200, `computed-inventory-value loads, got ${inventoryAfter.status}`);

  const deltaValue = Number(inventoryAfter.data.computedValue) - Number(inventoryBaseline.data.computedValue);
  const deltaQty = Number(inventoryAfter.data.totalQuantity) - Number(inventoryBaseline.data.totalQuantity);
  const deltaProducts = Number(inventoryAfter.data.productCount) - Number(inventoryBaseline.data.productCount);

  // Product A: branch1 10 (run1 +5, run3 +5) + branch2 5 (run2) = 15 units * cost 10 = 150
  // Product B: branch1 6 (run1 +3, run3 +3) + branch2 3 (run2) = 9 units * cost 20 = 180
  approx(deltaValue, 150 + 180, 'computed inventory value delta reflects both products across both branches');
  approx(deltaQty, 15 + 9, 'computed total quantity delta reflects both branches combined');
  approx(deltaProducts, 2, 'computed product count delta = 2 new products with stock (A and B)');
  console.log();

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main()
  .catch((e) => {
    console.error('Script error:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
