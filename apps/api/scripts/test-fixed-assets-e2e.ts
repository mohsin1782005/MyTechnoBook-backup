// End-to-end test for Fixed Assets & Depreciation. Requires the dev server running on
// localhost:3000, and the DEPRECIATION JournalReferenceType migration applied + prisma
// generate re-run for the /depreciate assertions to pass.
// Run with: npx ts-node scripts/test-fixed-assets-e2e.ts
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
  console.log('=== Fixed Assets & Depreciation end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' }, include: { branches: true } });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const branch = tenant.branches[0];
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');

  const token = jwt.sign(
    { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );

  await api(token, 'POST', '/accounting/chart-of-accounts/seed');

  console.log('--- Test 1: create asset with STRAIGHT_LINE, validation ---');
  const noLifeRes = await api(token, 'POST', '/fixed-assets', {
    branchId: branch.id,
    name: 'Delivery Van',
    purchasePrice: 12000,
    purchaseDate: new Date().toISOString(),
    depreciationMethod: 'STRAIGHT_LINE',
  });
  assert(noLifeRes.status === 400, `STRAIGHT_LINE without usefulLifeMonths rejected - status ${noLifeRes.status}`);

  const assetRes = await api(token, 'POST', '/fixed-assets', {
    branchId: branch.id,
    name: 'Delivery Van',
    purchasePrice: 12000,
    purchaseDate: new Date().toISOString(),
    depreciationMethod: 'STRAIGHT_LINE',
    usefulLifeMonths: 24,
  });
  assert(assetRes.status === 201, `Asset created - status ${assetRes.status}`);
  const asset = assetRes.json;

  const dbAsset = await prisma.fixedAsset.findUnique({ where: { id: asset.id } });
  assert(Number(dbAsset?.currentValue) === 12000, `DB currentValue initialized to purchasePrice (got ${dbAsset?.currentValue})`);
  assert(dbAsset?.isActive === true, `DB isActive true by default (got ${dbAsset?.isActive})`);

  console.log('\n--- Test 2: run depreciation twice (monthly straight-line) ---');
  const dep1Res = await api(token, 'POST', `/fixed-assets/${asset.id}/depreciate`);
  assert(dep1Res.status === 201, `First depreciation run succeeds - status ${dep1Res.status}`);

  const dbAssetAfterDep1 = await prisma.fixedAsset.findUnique({ where: { id: asset.id } });
  // 12000 / 24 months = 500/month
  assert(Number(dbAssetAfterDep1?.currentValue) === 11500, `DB currentValue is 11500 after 1 month (12000 - 500) (got ${dbAssetAfterDep1?.currentValue})`);

  const journal1 = await prisma.journalEntry.findFirst({
    where: { referenceType: 'DEPRECIATION', referenceId: asset.id },
    include: { lines: true },
  });
  assert(!!journal1, 'JournalEntry created for first depreciation run, tagged DEPRECIATION');
  if (journal1) {
    const totalDebit = journal1.lines.filter((l) => l.direction === 'DEBIT').reduce((s, l) => s + Number(l.amount), 0);
    const totalCredit = journal1.lines.filter((l) => l.direction === 'CREDIT').reduce((s, l) => s + Number(l.amount), 0);
    assert(totalDebit === 500 && totalCredit === 500, `Depreciation journal balanced at 500 (Dr ${totalDebit} / Cr ${totalCredit})`);
  }

  const dep2Res = await api(token, 'POST', `/fixed-assets/${asset.id}/depreciate`);
  assert(dep2Res.status === 201, `Second depreciation run succeeds - status ${dep2Res.status}`);
  const dbAssetAfterDep2 = await prisma.fixedAsset.findUnique({ where: { id: asset.id } });
  assert(Number(dbAssetAfterDep2?.currentValue) === 11000, `DB currentValue is 11000 after 2 months (got ${dbAssetAfterDep2?.currentValue})`);

  console.log('\n--- Test 3: dispose asset, then confirm further depreciation/dispose rejected ---');
  const disposeRes = await api(token, 'POST', `/fixed-assets/${asset.id}/dispose`);
  assert(disposeRes.status === 201, `Dispose succeeds - status ${disposeRes.status}`);

  const dbAssetAfterDispose = await prisma.fixedAsset.findUnique({ where: { id: asset.id } });
  assert(dbAssetAfterDispose?.isActive === false, `DB isActive is false after dispose (got ${dbAssetAfterDispose?.isActive})`);

  const depAfterDisposeRes = await api(token, 'POST', `/fixed-assets/${asset.id}/depreciate`);
  assert(depAfterDisposeRes.status === 400, `Depreciating a disposed asset rejected - status ${depAfterDisposeRes.status}`);

  const redisposeRes = await api(token, 'POST', `/fixed-assets/${asset.id}/dispose`);
  assert(redisposeRes.status === 400, `Re-disposing an already-disposed asset rejected - status ${redisposeRes.status}`);

  console.log('\n--- Test 4: NONE depreciation method cannot be depreciated ---');
  const noneAssetRes = await api(token, 'POST', '/fixed-assets', {
    branchId: branch.id,
    name: 'Land Parcel',
    purchasePrice: 50000,
    purchaseDate: new Date().toISOString(),
    depreciationMethod: 'NONE',
  });
  assert(noneAssetRes.status === 201, `NONE-method asset created - status ${noneAssetRes.status}`);

  const depNoneRes = await api(token, 'POST', `/fixed-assets/${noneAssetRes.json.id}/depreciate`);
  assert(depNoneRes.status === 400, `Depreciating a NONE-method asset rejected - status ${depNoneRes.status}`);

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
