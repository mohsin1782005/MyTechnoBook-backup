// End-to-end test for Promotions. Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-promotions-e2e.ts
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

function daysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

async function main() {
  console.log('=== Promotions end-to-end test ===\n');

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
    data: { tenantId: tenant.id, name: `Promo Test Product ${suffix}`, sku: `PROMO-${suffix}`, unitPrice: 100 },
  });

  console.log('--- Test 1: PERCENTAGE_DISCOUNT ---');
  const pctPromoRes = await api(token, 'POST', '/promotions', {
    name: '10% off',
    type: 'PERCENTAGE_DISCOUNT',
    productId: product.id,
    discountValue: 10,
    startsAt: daysFromNow(-1),
    endsAt: daysFromNow(30),
  });
  assert(pctPromoRes.status === 201, `Percentage promotion created - status ${pctPromoRes.status}`);

  const dbPromo = await prisma.promotion.findUnique({ where: { id: pctPromoRes.json.id } });
  assert(dbPromo?.isActive === true, `DB promotion isActive true by default (got ${dbPromo?.isActive})`);

  const pctCalcRes = await api(token, 'POST', '/promotions/calculate-discount', {
    productId: product.id,
    quantity: 2,
    unitPrice: 100,
  });
  assert(pctCalcRes.status === 201, `Calculate-discount succeeds - status ${pctCalcRes.status}`);
  assert(pctCalcRes.json.bestDiscount === 20, `10% of 200 subtotal = 20 discount (got ${pctCalcRes.json.bestDiscount})`);
  assert(pctCalcRes.json.finalTotal === 180, `Final total is 180 (got ${pctCalcRes.json.finalTotal})`);

  console.log('\n--- Test 2: FIXED_DISCOUNT capped at subtotal ---');
  const fixedPromoRes = await api(token, 'POST', '/promotions', {
    name: '$500 off (should cap)',
    type: 'FIXED_DISCOUNT',
    productId: product.id,
    discountValue: 500,
    startsAt: daysFromNow(-1),
    endsAt: daysFromNow(30),
  });
  assert(fixedPromoRes.status === 201, `Fixed-discount promotion created - status ${fixedPromoRes.status}`);

  const fixedCalcRes = await api(token, 'POST', '/promotions/calculate-discount', {
    productId: product.id,
    quantity: 1,
    unitPrice: 100,
  });
  // Two promos now active on this product; the fixed $500 promo (capped at 100) beats the 10% ($10) promo.
  assert(fixedCalcRes.json.bestDiscount === 100, `Fixed discount capped at subtotal (100) chosen as best (got ${fixedCalcRes.json.bestDiscount})`);
  assert(fixedCalcRes.json.appliedPromotion.type === 'FIXED_DISCOUNT', `Applied promotion type is FIXED_DISCOUNT (got ${fixedCalcRes.json.appliedPromotion?.type})`);

  console.log('\n--- Test 3: BOGO (buy one get one) ---');
  const bogoProduct = await prisma.product.create({
    data: { tenantId: tenant.id, name: `BOGO Test Product ${suffix}`, sku: `BOGO-${suffix}`, unitPrice: 50 },
  });
  const bogoPromoRes = await api(token, 'POST', '/promotions', {
    name: 'Buy one get one free',
    type: 'BOGO',
    productId: bogoProduct.id,
    minQuantity: 2,
    discountValue: 1,
    startsAt: daysFromNow(-1),
    endsAt: daysFromNow(30),
  });
  assert(bogoPromoRes.status === 201, `BOGO promotion created - status ${bogoPromoRes.status}`);

  const bogoCalcRes = await api(token, 'POST', '/promotions/calculate-discount', {
    productId: bogoProduct.id,
    quantity: 5,
    unitPrice: 50,
  });
  // 5 units / 2 = 2 free units * $50 = $100 discount
  assert(bogoCalcRes.json.bestDiscount === 100, `BOGO discount for qty 5 is 100 (2 free units) (got ${bogoCalcRes.json.bestDiscount})`);

  const bogoBelowMinRes = await api(token, 'POST', '/promotions/calculate-discount', {
    productId: bogoProduct.id,
    quantity: 1,
    unitPrice: 50,
  });
  assert(bogoBelowMinRes.json.bestDiscount === 0, `BOGO not applicable below minQuantity (got ${bogoBelowMinRes.json.bestDiscount})`);

  console.log('\n--- Test 4: expired and deactivated promotions are excluded ---');
  const expiredProduct = await prisma.product.create({
    data: { tenantId: tenant.id, name: `Expired Promo Product ${suffix}`, sku: `EXP-${suffix}`, unitPrice: 100 },
  });
  const expiredPromoRes = await api(token, 'POST', '/promotions', {
    name: 'Expired promo',
    type: 'PERCENTAGE_DISCOUNT',
    productId: expiredProduct.id,
    discountValue: 50,
    startsAt: daysFromNow(-30),
    endsAt: daysFromNow(-1),
  });
  const expiredCalcRes = await api(token, 'POST', '/promotions/calculate-discount', {
    productId: expiredProduct.id,
    quantity: 1,
    unitPrice: 100,
  });
  assert(expiredCalcRes.json.bestDiscount === 0, `Expired promotion not applied (got ${expiredCalcRes.json.bestDiscount})`);

  const deactivateRes = await api(token, 'POST', `/promotions/${pctPromoRes.json.id}/deactivate`);
  assert(deactivateRes.status === 201, `Deactivate succeeds - status ${deactivateRes.status}`);
  const dbPromoAfterDeactivate = await prisma.promotion.findUnique({ where: { id: pctPromoRes.json.id } });
  assert(dbPromoAfterDeactivate?.isActive === false, `DB isActive is false after deactivate (got ${dbPromoAfterDeactivate?.isActive})`);

  const afterDeactivateCalcRes = await api(token, 'POST', '/promotions/calculate-discount', {
    productId: product.id,
    quantity: 1,
    unitPrice: 100,
  });
  // Only the fixed-discount promo (capped at 100) should remain active on `product`.
  assert(
    afterDeactivateCalcRes.json.applicablePromotions.every((p: any) => p.type !== 'PERCENTAGE_DISCOUNT'),
    'Deactivated percentage promotion no longer appears in applicable promotions',
  );

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('SCRIPT ERROR:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
