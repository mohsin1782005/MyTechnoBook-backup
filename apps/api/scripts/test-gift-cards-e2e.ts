// End-to-end test for Gift Cards. Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-gift-cards-e2e.ts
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
  console.log('=== Gift Cards end-to-end test ===\n');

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
  const code = `GC-${suffix}`;

  console.log('--- Test 1: issue + duplicate code rejection ---');
  const issueRes = await api(token, 'POST', '/gift-cards', { code, initialValue: 100 });
  assert(issueRes.status === 201, `Gift card issued - status ${issueRes.status}`);
  const card = issueRes.json;

  const dbCard = await prisma.giftCard.findUnique({ where: { id: card.id } });
  assert(dbCard?.status === 'ACTIVE', `DB status is ACTIVE (got ${dbCard?.status})`);
  assert(Number(dbCard?.currentBalance) === 100, `DB currentBalance is 100 (got ${dbCard?.currentBalance})`);

  const dupRes = await api(token, 'POST', '/gift-cards', { code, initialValue: 50 });
  assert(dupRes.status === 409, `Duplicate code rejected - status ${dupRes.status}`);

  const lookupRes = await api(token, 'GET', `/gift-cards/code/${code}`);
  assert(lookupRes.status === 200 && lookupRes.json.id === card.id, `Lookup by code returns correct card - status ${lookupRes.status}`);

  console.log('\n--- Test 2: partial redeem, then over-redeem rejection ---');
  const redeem1Res = await api(token, 'POST', `/gift-cards/${card.id}/redeem`, { amount: 30 });
  assert(redeem1Res.status === 201, `Redeem 30 succeeds - status ${redeem1Res.status}`);

  const dbCardAfterRedeem1 = await prisma.giftCard.findUnique({ where: { id: card.id } });
  assert(Number(dbCardAfterRedeem1?.currentBalance) === 70, `DB balance is 70 after redeeming 30 (got ${dbCardAfterRedeem1?.currentBalance})`);
  assert(dbCardAfterRedeem1?.status === 'ACTIVE', `DB status still ACTIVE (partial redeem) (got ${dbCardAfterRedeem1?.status})`);

  const txn1 = await prisma.giftCardTransaction.findFirst({ where: { giftCardId: card.id } });
  assert(txn1?.amount.toNumber() === 30 && txn1?.balanceAfter.toNumber() === 70, `GiftCardTransaction recorded amount=30, balanceAfter=70`);

  const overRedeemRes = await api(token, 'POST', `/gift-cards/${card.id}/redeem`, { amount: 1000 });
  assert(overRedeemRes.status === 400, `Over-redeem rejected - status ${overRedeemRes.status}`);

  console.log('\n--- Test 3: redeem full remaining balance -> status becomes REDEEMED ---');
  const redeem2Res = await api(token, 'POST', `/gift-cards/${card.id}/redeem`, { amount: 70 });
  assert(redeem2Res.status === 201, `Redeem remaining 70 succeeds - status ${redeem2Res.status}`);

  const dbCardAfterFull = await prisma.giftCard.findUnique({ where: { id: card.id } });
  assert(Number(dbCardAfterFull?.currentBalance) === 0, `DB balance is 0 (got ${dbCardAfterFull?.currentBalance})`);
  assert(dbCardAfterFull?.status === 'REDEEMED', `DB status is REDEEMED after full balance used (got ${dbCardAfterFull?.status})`);

  const redeemAfterFullRes = await api(token, 'POST', `/gift-cards/${card.id}/redeem`, { amount: 1 });
  assert(redeemAfterFullRes.status === 400, `Redeeming an already-REDEEMED card rejected - status ${redeemAfterFullRes.status}`);

  const historyRes = await api(token, 'GET', `/gift-cards/${card.id}/transactions`);
  assert(historyRes.status === 200 && historyRes.json.length === 2, `Transaction history has 2 entries (got ${historyRes.json?.length})`);

  console.log('\n--- Test 4: cancel an ACTIVE card, then confirm redeem is blocked ---');
  const card2Res = await api(token, 'POST', '/gift-cards', { code: `${code}-2`, initialValue: 50 });
  const card2 = card2Res.json;

  const cancelRes = await api(token, 'POST', `/gift-cards/${card2.id}/cancel`);
  assert(cancelRes.status === 201, `Cancel succeeds - status ${cancelRes.status}`);

  const dbCard2 = await prisma.giftCard.findUnique({ where: { id: card2.id } });
  assert(dbCard2?.status === 'CANCELLED', `DB status is CANCELLED (got ${dbCard2?.status})`);

  const redeemCancelledRes = await api(token, 'POST', `/gift-cards/${card2.id}/redeem`, { amount: 10 });
  assert(redeemCancelledRes.status === 400, `Redeeming a CANCELLED card rejected - status ${redeemCancelledRes.status}`);

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
