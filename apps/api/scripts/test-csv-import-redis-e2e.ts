// End-to-end test confirming the app connects cleanly to the new Upstash
// Redis instance (fresh account, fresh quota) after the REDIS_URL swap, and
// that CSV import actually works end-to-end again: enqueue (Queue.add),
// process (Worker consumes the job, writes real Products), and status poll
// (Queue.getJob) all round-trip through Redis successfully.
// Requires the dev server running on localhost:3000 with the new REDIS_URL.
// Run with: npx ts-node scripts/test-csv-import-redis-e2e.ts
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

function tokenFor(user: { id: string; email: string; role: string }, tenantId: string) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, tenantId },
    process.env.JWT_SECRET || 'fallback-secret',
    { expiresIn: '1h' },
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log('=== New Upstash Redis instance - CSV import end-to-end test ===\n');

  const tenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' } });
  if (!tenant) throw new Error('No ACTIVE tenant found');
  const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
  if (!adminUser) throw new Error('No ADMIN user found');
  const adminToken = tokenFor(adminUser, tenant.id);

  const suffix = Date.now();
  const productName = `Redis Test Product ${suffix}`;
  const csvContent = `name,sku,price,category\n${productName},SKU-${suffix},19.99,Test\n`;
  const csvBlob = new Blob([csvContent], { type: 'text/csv' });

  console.log('\n1. Enqueue a CSV import (Queue.add - tests write access to the new instance):');
  const form = new FormData();
  form.append('file', csvBlob, 'test-import.csv');
  const importRes = await fetch(`${BASE_URL}/products/import`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: form,
  });
  const importJson = await importRes.json().catch(() => null);
  assert(importRes.status === 201 || importRes.status === 200, `import enqueued (got ${importRes.status}: ${JSON.stringify(importJson)})`);
  const jobId = importJson?.jobId;
  assert(!!jobId, `a jobId was returned (got ${jobId})`);

  console.log('\n2. Poll job status until it completes (Queue.getJob - tests read access):');
  let finalStatus: any = null;
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    const statusRes = await fetch(`${BASE_URL}/products/import-status/${jobId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const statusJson = await statusRes.json().catch(() => null);
    if (statusJson?.status === 'completed' || statusJson?.status === 'failed') {
      finalStatus = statusJson;
      break;
    }
  }
  assert(finalStatus !== null, `job reached a terminal state within 10s (got ${JSON.stringify(finalStatus)})`);
  assert(finalStatus?.status === 'completed', `job completed successfully, not failed (got status: ${finalStatus?.status}, failedReason: ${finalStatus?.failedReason})`);

  console.log('\n3. The product was actually written to the database (the Worker really processed the job):');
  const created = await prisma.product.findFirst({ where: { tenantId: tenant.id, name: productName } });
  assert(!!created, `product "${productName}" exists in the database`);

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
