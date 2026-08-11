// End-to-end test for the auth.service.ts login() error-message fix:
// a genuine bad-credentials response from Supabase must still say "Invalid
// email or password" (401); a network/connectivity failure reaching
// Supabase must say "Service temporarily unavailable, please try again."
// (503) instead of being disguised as bad credentials.
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-auth-login-error-classification-e2e.ts
import { PrismaClient } from '@prisma/client';
import { createClient, isAuthRetryableFetchError } from '@supabase/supabase-js';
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
  console.log('=== auth.service.ts login() error-message classification - end-to-end test ===\n');

  // --- Case 1: genuine bad credentials, live server, real account ---
  // Reuses a real seeded user (any tenant's ADMIN) so this is a real
  // Supabase round-trip, not a synthetic JWT - the whole point is testing
  // what signInWithPassword itself returns.
  const anyUser = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
  if (!anyUser) throw new Error('No ADMIN user found to test against');

  console.log(`\n1. Real account (${anyUser.email}), deliberately wrong password:`);
  const badCreds = await api('POST', '/auth/login', {
    email: anyUser.email,
    password: 'definitely-the-wrong-password-12345',
  });
  assert(badCreds.status === 401, `status is 401, not 503 (got ${badCreds.status})`);
  assert(
    badCreds.json?.message === 'Invalid email or password',
    `message is exactly "Invalid email or password" (got "${badCreds.json?.message}")`,
  );

  console.log('\n2. Unknown email entirely (same code path, same message expected):');
  const unknownEmail = await api('POST', '/auth/login', {
    email: `nobody-${Date.now()}@nowhere-real.test`,
    password: 'whatever123',
  });
  assert(unknownEmail.status === 401, `status is 401 (got ${unknownEmail.status})`);
  assert(
    unknownEmail.json?.message === 'Invalid email or password',
    `message is exactly "Invalid email or password" (got "${unknownEmail.json?.message}")`,
  );

  // --- Case 2: a genuine network/connectivity failure reaching Supabase ---
  // Can't force the live server's own configured Supabase client to fail
  // without touching its env/config, so this isolates the exact mechanism
  // being relied on instead: point a throwaway client at a host that
  // cannot resolve, and confirm the SDK really does classify that as
  // AuthRetryableFetchError (not a generic/other error type) - this is the
  // same DNS-failure shape seen in the real server log during the original
  // investigation (getaddrinfo ENOTFOUND).
  console.log('\n3. A genuine DNS/connectivity failure is classified as AuthRetryableFetchError:');
  const deadClient = createClient(
    'https://this-host-does-not-exist-12345.invalid',
    'fake-anon-key-for-classification-test-only',
  );
  const { error: networkError } = await deadClient.auth.signInWithPassword({
    email: 'irrelevant@example.com',
    password: 'irrelevant',
  });
  assert(!!networkError, 'the SDK returns an error for an unreachable host (not silently ok)');
  assert(
    isAuthRetryableFetchError(networkError),
    `isAuthRetryableFetchError correctly identifies it (got name="${(networkError as any)?.name}")`,
  );

  // --- Case 3: confirm a genuine bad-credentials error is NOT misclassified
  // as retryable (the inverse check - both branches actually branch) ---
  console.log('\n4. A genuine bad-credentials error is NOT classified as retryable (both branches actually differ):');
  const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!);
  const { error: credsError } = await supabase.auth.signInWithPassword({
    email: anyUser.email,
    password: 'definitely-the-wrong-password-12345',
  });
  assert(!!credsError, 'a real bad-credentials call against Supabase does return an error');
  assert(
    !isAuthRetryableFetchError(credsError),
    `isAuthRetryableFetchError correctly does NOT flag it as retryable (got name="${(credsError as any)?.name}")`,
  );

  console.log(`\n=== ${passed} passed, ${failed} failed ===`);
  await prisma.$disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
