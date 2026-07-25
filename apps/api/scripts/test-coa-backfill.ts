// One-off verification/backfill: confirms whether the two existing tenants have codes
// 1040/5060 (added when Fixed Assets was built) seeded, and backfills via the existing
// idempotent seed endpoint if not. Run with: npx ts-node scripts/test-coa-backfill.ts
import { PrismaClient } from '@prisma/client';
import * as jwt from 'jsonwebtoken';
import 'dotenv/config';

const prisma = new PrismaClient();
const BASE_URL = 'http://localhost:3000';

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
  const tenants = await prisma.tenant.findMany({ where: { status: 'ACTIVE' } });
  console.log(`Found ${tenants.length} ACTIVE tenant(s)\n`);

  for (const tenant of tenants) {
    console.log(`--- ${tenant.name} (${tenant.id}) ---`);

    const before = await prisma.chartOfAccount.findMany({
      where: { tenantId: tenant.id, code: { in: ['1040', '5060'] } },
    });
    console.log(`  Before: has codes ${before.map((a) => a.code).join(', ') || '(none)'}`);

    if (before.length === 2) {
      console.log('  Already has both accounts - no backfill needed.\n');
      continue;
    }

    const adminUser = await prisma.user.findFirst({ where: { tenantId: tenant.id, role: 'ADMIN' } });
    if (!adminUser) {
      console.log('  No ADMIN user found for this tenant - skipping.\n');
      continue;
    }

    const token = jwt.sign(
      { sub: adminUser.id, email: adminUser.email, role: adminUser.role, tenantId: tenant.id },
      process.env.JWT_SECRET || 'fallback-secret',
      { expiresIn: '1h' },
    );

    const seedRes = await api(token, 'POST', '/accounting/chart-of-accounts/seed');
    console.log(`  Seed call: status ${seedRes.status}, response: ${JSON.stringify(seedRes.json)}`);

    const after = await prisma.chartOfAccount.findMany({
      where: { tenantId: tenant.id, code: { in: ['1040', '5060'] } },
    });
    console.log(`  After: has codes ${after.map((a) => a.code).join(', ') || '(none)'}\n`);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
