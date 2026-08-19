// End-to-end test for the two post-audit AI Dashboard guardrails:
// 1. Global daily Gemini call cap (ai:ratelimit:global:{date} in Redis,
//    enforced in gemini-client.service.ts before every real call).
// 2. Max length on /ai-dashboard/ask's `question` field (AskQuestionDto,
//    500 chars, in ai-dashboard.controller.ts).
//
// Deliberately minimizes real Gemini calls (the key behind this now has
// real billing attached) - exactly ONE live /ask call proves the normal
// path still works end-to-end; the cap-exceeded scenario is simulated by
// pre-seeding the Redis counter directly, so hitting the cap costs zero
// real Gemini calls (that's the whole point of enforceGlobalCap running
// before the network call). The Redis global counter is reset back to its
// prior value afterward so this test run doesn't cap real traffic for the
// rest of the day.
//
// Requires the dev server running on localhost:3000.
// Run with: npx ts-node scripts/test-ai-guardrails-e2e.ts
import { PrismaClient } from '@prisma/client';
import * as jwt from 'jsonwebtoken';
import Redis from 'ioredis';
import 'dotenv/config';

const prisma = new PrismaClient();
const BASE_URL = 'http://localhost:3000';
const redis = new Redis(process.env.REDIS_URL!);
// Must match GLOBAL_RATE_LIMIT_PER_DAY in gemini-client.service.ts - kept as
// one named constant here (rather than hardcoded 300s scattered below) so
// the next cap change only needs updating in two places, not searching for
// magic numbers.
const GLOBAL_CAP = 300;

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

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

async function main() {
  const admin = await prisma.user.findFirst({
    where: { role: 'ADMIN', isActive: true, tenant: { status: 'ACTIVE', trialEndsAt: null } },
    include: { tenant: true },
  });
  if (!admin) throw new Error('No non-trial ACTIVE ADMIN user found to test with.');
  console.log(`Using tenant: ${admin.tenant!.name} (${admin.tenantId}), admin: ${admin.email}\n`);

  const token = mint(admin.id, admin.email, 'ADMIN', admin.tenantId);
  const globalKey = `ai:ratelimit:global:${todayKey()}`;

  // ---------------------------------------------------------------------
  console.log('Phase A: normal usage still works (one real /ask call)');
  const priorGlobalRaw = await redis.get(globalKey);
  const priorGlobal = priorGlobalRaw ? parseInt(priorGlobalRaw, 10) : null;

  // Unique question so it can't be served from the 1-hour chat cache.
  const uniqueQuestion = `what is my lowest stock item (guardrail-test-${Date.now()})`;
  const askRes = await api(token, 'POST', '/ai-dashboard/ask', { question: uniqueQuestion });
  assert(askRes.status === 200, `normal /ask returns 200 (got ${askRes.status})`);
  assert(
    askRes.data?.status === 'ok' || askRes.data?.status === 'unsupported',
    `normal /ask is NOT 'unavailable' (got status=${askRes.data?.status}, answer="${askRes.data?.answer}")`,
  );

  const globalAfterOneCall = await redis.get(globalKey);
  assert(
    globalAfterOneCall !== null && parseInt(globalAfterOneCall, 10) >= (priorGlobal ?? 0) + 1,
    `global counter incremented by the real call (before=${priorGlobal ?? 0}, after=${globalAfterOneCall})`,
  );

  const insightsRes = await api(token, 'GET', '/ai-dashboard/insights');
  assert(insightsRes.status === 200, `GET /ai-dashboard/insights still returns 200 (got ${insightsRes.status})`);

  const summariesRes = await api(token, 'GET', '/ai-dashboard/chart-summaries');
  assert(summariesRes.status === 200, `GET /ai-dashboard/chart-summaries still returns 200 (got ${summariesRes.status})`);

  // ---------------------------------------------------------------------
  console.log('\nPhase B: global cap exceeded -> graceful fallback, zero real Gemini calls');
  const counterBeforeSim = await redis.get(globalKey);
  // Seed the counter to exactly the cap so the very next increment (cap+1)
  // trips enforceGlobalCap() - without touching the source constant.
  await redis.set(globalKey, String(GLOBAL_CAP), 'EX', 60 * 60 * 24);

  const capQuestion = `what are my top products (guardrail-test-cap-${Date.now()})`;
  const capRes = await api(token, 'POST', '/ai-dashboard/ask', { question: capQuestion });
  assert(capRes.status === 200, `/ask under exceeded global cap still returns HTTP 200, not a crash (got ${capRes.status})`);
  assert(
    capRes.data?.status === 'unavailable',
    `/ask under exceeded global cap reports status='unavailable' (got ${capRes.data?.status})`,
  );
  assert(
    capRes.data?.answer === 'The AI assistant has reached its platform-wide daily usage limit - please try again tomorrow.',
    `/ask under exceeded global cap returns the distinct daily-limit message (got "${capRes.data?.answer}")`,
  );

  const counterAfterCapAsk = await redis.get(globalKey);
  // classify() is the only Gemini call ask() attempts before giving up, so
  // exactly one more increment (cap -> cap+1) should occur, then the second
  // call (phrase(), which classify() failing short-circuits before reaching)
  // never happens.
  assert(
    counterAfterCapAsk === String(GLOBAL_CAP + 1),
    `global counter advanced by exactly one blocked attempt to cap+1=${GLOBAL_CAP + 1}, no real call made (got ${counterAfterCapAsk})`,
  );

  // Force insights/chart-summaries to recompute today (bypass their own
  // once-per-day cache) so the cap-exceeded path is actually exercised
  // rather than served from an earlier cache hit.
  await redis.del(`ai:insights:${admin.tenantId}:${todayKey()}`);
  await redis.del(`ai:chartsummary:${admin.tenantId}:${todayKey()}`);

  const insightsCapRes = await api(token, 'GET', '/ai-dashboard/insights');
  assert(insightsCapRes.status === 200, `insights under exceeded cap still returns 200, not a crash (got ${insightsCapRes.status})`);
  const insightsList = insightsCapRes.data?.insights ?? [];
  assert(
    insightsList.length === 0 || insightsList.every((i: any) => i.aiPhrased === false),
    `every insight card under exceeded cap used the non-AI template fallback (aiPhrased:false), never blank`,
  );
  assert(
    insightsList.every((i: any) => typeof i.message === 'string' && i.message.length > 0),
    `every insight card still has readable text under exceeded cap`,
  );

  const summariesCapRes = await api(token, 'GET', '/ai-dashboard/chart-summaries');
  assert(summariesCapRes.status === 200, `chart-summaries under exceeded cap still returns 200, not a crash (got ${summariesCapRes.status})`);
  const summariesList = summariesCapRes.data?.summaries ?? [];
  assert(
    summariesList.length === 5 && summariesList.every((s: any) => s.aiPhrased === false),
    `all 5 chart summaries under exceeded cap used the non-AI template fallback`,
  );

  // Restore the real counter so this test doesn't cap production traffic
  // for the rest of the UTC day.
  if (counterBeforeSim !== null) {
    await redis.set(globalKey, counterBeforeSim, 'EX', 60 * 60 * 24);
  } else {
    await redis.del(globalKey);
  }
  console.log('  (restored global counter to its pre-test value)');

  // ---------------------------------------------------------------------
  console.log('\nPhase C: /ask question length validation (zero Gemini calls - rejected before the service layer)');
  const tooLong = 'a'.repeat(501);
  const tooLongRes = await api(token, 'POST', '/ai-dashboard/ask', { question: tooLong });
  assert(tooLongRes.status === 400, `501-char question is rejected with HTTP 400 (got ${tooLongRes.status})`);
  const msg = Array.isArray(tooLongRes.data?.message) ? tooLongRes.data.message.join(' ') : String(tooLongRes.data?.message);
  assert(/500 characters/i.test(msg), `400 response names the 500-char limit (got "${msg}")`);

  // Boundary: exactly 500 chars must pass DTO validation. Keep the global
  // counter pinned over-cap for just this one call so the boundary-valid
  // request is proven to reach the service layer (no 400) but still costs
  // zero real Gemini calls (falls into the same graceful path as Phase B).
  await redis.set(globalKey, String(GLOBAL_CAP * 5), 'EX', 60 * 60 * 24);
  const exactly500 = 'a'.repeat(500);
  const boundaryRes = await api(token, 'POST', '/ai-dashboard/ask', { question: exactly500 });
  assert(boundaryRes.status === 200, `exactly-500-char question passes validation, HTTP 200 (got ${boundaryRes.status})`);
  assert(
    boundaryRes.data?.status === 'unavailable',
    `(zero-cost check) 500-char question reached the service layer, not blocked by validation`,
  );

  // Restore again after the boundary check.
  if (counterBeforeSim !== null) {
    await redis.set(globalKey, counterBeforeSim, 'EX', 60 * 60 * 24);
  } else {
    await redis.del(globalKey);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  await prisma.$disconnect();
  redis.disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
