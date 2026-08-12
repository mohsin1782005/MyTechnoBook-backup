// End-to-end test for the auth.service.ts register() CAPTCHA-verification
// fix: a genuine bad/invalid Turnstile token still says "CAPTCHA
// verification failed" (400); a network failure reaching Cloudflare's
// siteverify endpoint now says "Service temporarily unavailable" (503)
// instead of being misreported as the user's fault - same distinction
// already applied to login()/verifyPassword() earlier tonight
// (isAuthRetryableFetchError), just for the captcha path this time.
// Requires the dev server running on localhost:3000 with a real
// TURNSTILE_SECRET_KEY configured (so the "genuine rejection" case is a
// real Cloudflare round-trip, not just a missing-config short-circuit).
// Run with: npx ts-node scripts/test-captcha-error-classification-e2e.ts
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';
import { AuthService } from '../src/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';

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

async function api(method: string, path: string, body?: any) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function main() {
  console.log(
    '=== register() CAPTCHA error classification - end-to-end test ===\n',
  );

  if (!process.env.TURNSTILE_SECRET_KEY) {
    console.log(
      'TURNSTILE_SECRET_KEY not set locally - skipping (nothing to classify without it).',
    );
    process.exit(0);
  }

  const suffix = Date.now();

  console.log(
    '\n1. A garbage (genuinely invalid) captcha token - live server, real Cloudflare round-trip:',
  );
  const badToken = await api('POST', '/auth/register', {
    businessName: `Captcha Test Biz ${suffix}`,
    subdomain: `captcha-test-${suffix}`,
    ownerName: 'Captcha Test Owner',
    email: `captcha-test-${suffix}@example.com`,
    password: 'CaptchaTest123!',
    captchaToken: 'definitely-not-a-real-turnstile-token',
    signupType: 'TRIAL',
  });
  assert(
    badToken.status === 400,
    `status is 400, not 503 (got ${badToken.status})`,
  );
  assert(
    badToken.json?.message === 'CAPTCHA verification failed. Please try again.',
    `message is exactly "CAPTCHA verification failed. Please try again." (got "${badToken.json?.message}")`,
  );

  console.log(
    '\n2. A genuine network failure reaching Cloudflare - direct unit-level check:',
  );
  // Same isolation approach as the earlier login()/verifyPassword() tests:
  // exercise the real AuthService.register() so it uses the real
  // ServiceUnavailableException class, but force the exact failure mode
  // (fetch throwing) without needing to actually break this machine's DNS.
  const authService = new AuthService(
    new PrismaService(),
    new JwtService({ secret: 'test' }),
    {} as any, // AccountingService - never reached, captcha check runs first
  );
  const realFetch = global.fetch;
  global.fetch = () => {
    throw new TypeError('fetch failed');
  };

  let threw503 = false;
  let threwStatus: number | undefined;
  let threwMessage: string | undefined;
  try {
    await authService.register(
      `Captcha Network Test Biz ${suffix}`,
      `captcha-network-test-${suffix}`,
      'Captcha Network Test Owner',
      `captcha-network-test-${suffix}@example.com`,
      'CaptchaTest123!',
      'USD',
      'some-token-that-never-actually-reaches-cloudflare',
      'TRIAL',
    );
  } catch (e: any) {
    threw503 = e?.status === 503 || e?.getStatus?.() === 503;
    threwStatus = e?.status ?? e?.getStatus?.();
    threwMessage = e?.message;
  } finally {
    global.fetch = realFetch;
  }
  assert(
    threw503,
    `register() throws a 503 when Cloudflare is unreachable (got status ${threwStatus})`,
  );
  assert(
    threwMessage === 'Service temporarily unavailable, please try again.',
    `message is exactly "Service temporarily unavailable, please try again." (got "${threwMessage}")`,
  );

  console.log(
    '\n3. Confirm no tenant was created by either failed attempt (both genuinely rejected, not silently succeeded):',
  );
  const badTokenTenant = await prisma.tenant.findUnique({
    where: { subdomain: `captcha-test-${suffix}` },
  });
  assert(badTokenTenant === null, 'no tenant exists for the bad-token attempt');
  const networkFailTenant = await prisma.tenant.findUnique({
    where: { subdomain: `captcha-network-test-${suffix}` },
  });
  assert(
    networkFailTenant === null,
    'no tenant exists for the network-failure attempt',
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
