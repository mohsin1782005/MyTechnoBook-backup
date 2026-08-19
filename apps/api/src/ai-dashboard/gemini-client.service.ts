import { Injectable, Logger } from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';
import { RedisCacheService } from '../common/redis-cache.service';

// Milestone 5: the one place "always Flash, never Pro" is enforced - every
// caller in this module goes through this service, never touches
// GoogleGenAI directly, so there's a single point of control over which
// model/cost tier is actually used.
// 2026-08-20: gemini-2.5-flash returned a live 404 ("no longer available to
// new users") on the client's newly-created Gemini project - confirmed via
// scripts/test-ai-guardrails-e2e.ts against the real API, not a guess.
// Google's own error pointed at gemini-3.6-flash as the replacement.
const MODEL = 'gemini-3.6-flash';

// Post-audit hardening (2026-08-19): a platform-wide daily ceiling on actual
// Gemini calls, on top of (not instead of) the existing per-tenant /ask
// limit and the once-per-day insights/chart-summary caches. This is the one
// place that can see *every* call across all three callers (ask, insights,
// chart-summaries), so it's the only spot that can enforce a true global
// cap without duplicating the check three times. Same
// RedisCacheService.incrWithTtl() pattern as the per-tenant limiter in
// ai-dashboard.service.ts.
// 2026-08-20: lowered from 1000 to 300 after the gemini-3.6-flash swap -
// that model has no known way to disable "thinking" tokens (see the
// generateJson/generateText comments below), which made real per-call cost
// 2-3x what was assumed when 1000/day was first picked. At 1000/day,
// worst-case sustained cost was ~$56-61/month against a $25 one-time
// credit (~12-13 days to exhaust). At 300/day, worst-case sustained cost is
// ~$18.4/month - comfortably under $25 with real margin even at full daily
// saturation every single day - while still sitting well above today's
// actual per-tenant ceiling (~108/day), so normal usage is never affected.
const GLOBAL_RATE_LIMIT_TTL_SECONDS = 60 * 60 * 24; // 1 day
const GLOBAL_RATE_LIMIT_PER_DAY = 300;

/**
 * Thrown by generateJson/generateText when the platform-wide daily cap has
 * been hit, before any request is made to Gemini. Distinct from a generic
 * call failure so callers can show a "daily limit reached" message instead
 * of a generic "AI unavailable" one where they choose to.
 */
export class GeminiGlobalCapExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeminiGlobalCapExceededError';
  }
}

@Injectable()
export class GeminiClientService {
  private readonly logger = new Logger(GeminiClientService.name);
  private readonly client: GoogleGenAI;

  constructor(private cache: RedisCacheService) {
    this.client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }

  /**
   * Checked before every real Gemini call (both generateJson and
   * generateText below). Counts only calls that actually reach this point -
   * a cache hit upstream (chat cache, insights/chart-summary daily cache)
   * never increments this, same "only count real AI calls" principle as the
   * existing per-tenant limiter.
   */
  private async enforceGlobalCap(): Promise<void> {
    const key = `ai:ratelimit:global:${new Date().toISOString().slice(0, 10)}`;
    const count = await this.cache.incrWithTtl(key, GLOBAL_RATE_LIMIT_TTL_SECONDS);
    if (count > GLOBAL_RATE_LIMIT_PER_DAY) {
      throw new GeminiGlobalCapExceededError(
        `Global Gemini daily cap reached (${GLOBAL_RATE_LIMIT_PER_DAY}/day)`,
      );
    }
  }

  /**
   * Classification/extraction step - asks the model to return one JSON
   * object matching the shape described in the prompt, nothing else.
   * Deliberately no responseSchema enforcement (which needs a Type-based
   * schema built up field by field) - the prompt itself specifies the exact
   * shape, and the caller must independently validate the parsed result
   * against the known category enum before trusting it. That validation is
   * the real safety net, not schema enforcement on the model's output.
   *
   * thinkingConfig.thinkingBudget: 0 previously disabled extended reasoning
   * on gemini-2.5-flash (live-verified 2026-08-13, 22 thinking tokens on a
   * trivial prompt, billed at the output rate).
   *
   * 2026-08-20, after the gemini-3.6-flash swap: thinkingBudget: 0 is no
   * longer valid at all on this model - it returns a live 400
   * INVALID_ARGUMENT on every call, confirmed by isolating this exact field
   * against the real API (every other config option worked standalone).
   * Omitting thinkingConfig entirely was the only variant tested that
   * didn't error - but unlike 2.5-flash, gemini-3.6-flash appears to spend
   * a large, apparently fixed amount of thinking tokens regardless of
   * budget (~108-135 thoughtsTokenCount observed on a one-word reply, at
   * budget values of 1, 100, -1, and omitted alike) - there is currently no
   * known way to suppress it on this model. Priced into the per-call cost
   * estimate from the same conversation this change was made in.
   */
  async generateJson(systemPrompt: string, userInput: string): Promise<string | undefined> {
    await this.enforceGlobalCap();
    const response = await this.client.models.generateContent({
      model: MODEL,
      contents: userInput,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
      },
    });
    return response.text;
  }

  /** Phrasing step - a short plain-text sentence, not JSON. */
  async generateText(systemPrompt: string, userInput: string): Promise<string> {
    await this.enforceGlobalCap();
    const response = await this.client.models.generateContent({
      model: MODEL,
      contents: userInput,
      config: {
        systemInstruction: systemPrompt,
      },
    });
    return response.text?.trim() ?? '';
  }

  /** Non-fatal: callers decide the fallback (e.g. "not supported yet"), never crash the request. */
  logError(context: string, error: unknown) {
    this.logger.error(`Gemini call failed (${context})`, error instanceof Error ? error.stack : error);
  }
}
