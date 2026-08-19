import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersService } from '../orders/orders.service';
import { BranchesService } from '../branches/branches.service';
import { GeminiClientService, GeminiGlobalCapExceededError } from './gemini-client.service';
import { RedisCacheService } from '../common/redis-cache.service';
import {
  AI_CATEGORIES,
  CATEGORY_DESCRIPTIONS,
  AiUnavailableError,
  type AiCategory,
  type ClassificationResult,
} from './categories';

const CHAT_CACHE_TTL_SECONDS = 60 * 60; // 1 hour - identical question within this window skips the AI entirely.
const RATE_LIMIT_TTL_SECONDS = 60 * 60 * 24; // 1 day
const RATE_LIMIT_PER_TENANT_PER_DAY = 50;
const DEFAULT_RANGE_DAYS = 30;

const NOT_SUPPORTED_MESSAGE =
  "I can't answer that yet. I can help with: your lowest stock item, top products, revenue summary, sales by payment method, sales by branch, or staff performance.";

// Distinct from NOT_SUPPORTED_MESSAGE on purpose - see AiUnavailableError's
// comment. Never merge these two strings back into one.
const AI_UNAVAILABLE_MESSAGE =
  "The AI assistant isn't available right now (temporary issue on our end, not your question) - please try again shortly.";

// Post-audit hardening (2026-08-19): distinct from AI_UNAVAILABLE_MESSAGE on
// purpose, same reasoning as that constant's own comment - "try again
// shortly" is misleading when the real cause is the platform-wide daily cap,
// which won't clear until the next UTC day. Status stays 'unavailable'
// (unchanged API contract for the frontend) - only the wording differs.
const AI_GLOBAL_LIMIT_MESSAGE =
  'The AI assistant has reached its platform-wide daily usage limit - please try again tomorrow.';

/** True if `e` is, or was caused by, the global Gemini daily cap being hit. */
function isGlobalCapExceeded(e: unknown): boolean {
  return (
    e instanceof GeminiGlobalCapExceededError ||
    (e instanceof AiUnavailableError && e.cause instanceof GeminiGlobalCapExceededError)
  );
}

function normalizeQuestion(question: string): string {
  return question.trim().toLowerCase().replace(/\s+/g, ' ');
}

function defaultDateRange(): { fromDate: string; toDate: string } {
  const toDate = new Date();
  const fromDate = new Date(toDate);
  fromDate.setDate(fromDate.getDate() - DEFAULT_RANGE_DAYS);
  return { fromDate: fromDate.toISOString(), toDate: toDate.toISOString() };
}

@Injectable()
export class AiDashboardService {
  constructor(
    private prisma: PrismaService,
    private ordersService: OrdersService,
    private branchesService: BranchesService,
    private gemini: GeminiClientService,
    private cache: RedisCacheService,
  ) {}

  async ask(tenantId: string, question: string): Promise<{ answer: string; category: string | null; status: 'ok' | 'unsupported' | 'unavailable' }> {
    const normalized = normalizeQuestion(question);
    const hourBucket = Math.floor(Date.now() / (60 * 60 * 1000));
    const cacheKey = `ai:chat:${tenantId}:${hourBucket}:${normalized}`;

    const cached = await this.cache.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    // Rate limit only counts actual AI calls - checked after the cache
    // lookup above, not before, so a repeated question never costs the
    // tenant anything against their daily cap.
    const rateLimitKey = `ai:ratelimit:${tenantId}:${new Date().toISOString().slice(0, 10)}`;
    const count = await this.cache.incrWithTtl(rateLimitKey, RATE_LIMIT_TTL_SECONDS);
    if (count > RATE_LIMIT_PER_TENANT_PER_DAY) {
      throw new HttpException(
        `Daily AI question limit reached (${RATE_LIMIT_PER_TENANT_PER_DAY}/day). Try again tomorrow.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const branches = await this.branchesService.getBranches(tenantId);

    // classify() throws AiUnavailableError when the call itself failed
    // (quota, network, malformed response) - that is NOT the same thing as
    // the model cleanly saying "unknown", and must produce a different
    // message. This branch is deliberately not cached (CHAT_CACHE_TTL_SECONDS
    // below) since it's a transient condition, not a real answer - and the
    // per-tenant rate-limit slot above is still consumed even though the
    // call failed, matching the existing simple counting behavior (not
    // worth the added complexity/race risk of refunding it here).
    let classification: ClassificationResult;
    try {
      classification = await this.classify(question, branches.map((b) => b.name));
    } catch (e) {
      this.gemini.logError('classify', e);
      const answer = isGlobalCapExceeded(e) ? AI_GLOBAL_LIMIT_MESSAGE : AI_UNAVAILABLE_MESSAGE;
      return { answer, category: null, status: 'unavailable' };
    }

    let result: { answer: string; category: string | null; status: 'ok' | 'unsupported' };
    if (classification.category === 'unknown' || !AI_CATEGORIES.includes(classification.category as AiCategory)) {
      result = { answer: NOT_SUPPORTED_MESSAGE, category: null, status: 'unsupported' };
    } else {
      const category = classification.category as AiCategory;
      const branchId = this.resolveBranchId(classification.branchName, branches);
      const { fromDate, toDate } = defaultDateRange();
      const data = await this.fetchData(category, tenantId, {
        branchId,
        fromDate: classification.fromDate ?? fromDate,
        toDate: classification.toDate ?? toDate,
        limit: classification.limit,
      });
      const answer = await this.phrase(category, data);
      result = { answer, category, status: 'ok' };
    }

    await this.cache.set(cacheKey, JSON.stringify(result), CHAT_CACHE_TTL_SECONDS);
    return result;
  }

  /**
   * Throws AiUnavailableError (never returns null) on any failure - the
   * call site is responsible for turning that into AI_UNAVAILABLE_MESSAGE,
   * never NOT_SUPPORTED_MESSAGE. A clean model response of category:
   * "unknown" is NOT an error - it returns normally, and ask() above is
   * what turns that into NOT_SUPPORTED_MESSAGE.
   */
  private async classify(question: string, branchNames: string[]): Promise<ClassificationResult> {
    const today = new Date().toISOString().slice(0, 10);
    const categoryList = AI_CATEGORIES.map((c) => `- ${c}: ${CATEGORY_DESCRIPTIONS[c]}`).join('\n');
    const systemPrompt = `You classify a retail business owner's question into exactly one category, and extract any parameters mentioned.

Today's date is ${today}. This business's branches are: ${branchNames.length ? branchNames.join(', ') : '(none yet)'}.

Categories:
${categoryList}
- unknown: use this if the question doesn't clearly match any category above. Never guess.

Respond with ONLY a JSON object, no other text, matching exactly this shape:
{"category": "one of the category names above or \\"unknown\\"", "fromDate": "YYYY-MM-DD or omit", "toDate": "YYYY-MM-DD or omit", "branchName": "exact branch name from the list above if one was mentioned, or omit", "limit": number or omit}

Resolve relative dates ("last week", "this month", "yesterday") into real YYYY-MM-DD dates using today's date. If no date range is mentioned, omit fromDate/toDate entirely.`;

    let raw: string | undefined;
    try {
      raw = await this.gemini.generateJson(systemPrompt, question);
    } catch (e) {
      throw new AiUnavailableError('classification call failed', e);
    }
    if (!raw) {
      throw new AiUnavailableError('classification call returned no text');
    }
    try {
      return JSON.parse(raw) as ClassificationResult;
    } catch (e) {
      throw new AiUnavailableError('classification call returned malformed JSON', e);
    }
  }

  private resolveBranchId(
    branchName: string | undefined,
    branches: { id: string; name: string }[],
  ): string | undefined {
    if (!branchName) return undefined;
    const match = branches.find((b) => b.name.toLowerCase() === branchName.trim().toLowerCase());
    return match?.id;
  }

  private async fetchData(
    category: AiCategory,
    tenantId: string,
    params: { branchId?: string; fromDate: string; toDate: string; limit?: number },
  ): Promise<unknown> {
    switch (category) {
      case 'lowest_stock': {
        const [lowest] = await this.prisma.branchInventory.findMany({
          where: { tenantId, product: { isActive: true } },
          orderBy: { quantity: 'asc' },
          take: 1,
          include: { product: { select: { name: true } }, branch: { select: { name: true } } },
        });
        return lowest
          ? { product: lowest.product.name, quantity: lowest.quantity, branch: lowest.branch.name }
          : { message: 'No inventory recorded yet.' };
      }
      case 'top_products':
        return this.ordersService.getTopProducts(tenantId, params.branchId, params.fromDate, params.toDate, params.limit ?? 5);
      case 'revenue_summary':
        return this.ordersService.getSalesSummary(tenantId, params.branchId, params.fromDate, params.toDate);
      case 'sales_by_payment_method': {
        const summary = await this.ordersService.getSalesSummary(tenantId, params.branchId, params.fromDate, params.toDate);
        return summary.byPaymentMethod;
      }
      case 'sales_by_branch':
        return this.ordersService.getRevenueByBranch(tenantId, params.fromDate, params.toDate);
      case 'staff_performance':
        return this.ordersService.getSalesByCashier(tenantId, params.branchId, params.fromDate, params.toDate);
    }
  }

  private async phrase(category: AiCategory, data: unknown): Promise<string> {
    const systemPrompt = `You turn a piece of structured retail-business data into ONE short, direct sentence for a busy business owner - like "Your lowest stock item is Hammer 2.0, with 3 units remaining at Main Branch." No preamble, no "Based on the data", no markdown, just the sentence. Include the specific numbers/names from the data, not vague language. If the data is empty or shows no activity, say that plainly instead of inventing a number.`;
    try {
      const text = await this.gemini.generateText(systemPrompt, `Category: ${category}\nData: ${JSON.stringify(data)}`);
      return text || 'No data available for that yet.';
    } catch (e) {
      this.gemini.logError('phrase', e);
      if (isGlobalCapExceeded(e)) return AI_GLOBAL_LIMIT_MESSAGE;
      return 'Found the data, but could not phrase a response right now - please try again.';
    }
  }
}
