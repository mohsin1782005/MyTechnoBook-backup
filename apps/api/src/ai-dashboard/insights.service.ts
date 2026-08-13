import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersService } from '../orders/orders.service';
import { GeminiClientService } from './gemini-client.service';
import { RedisCacheService } from '../common/redis-cache.service';

// Milestone 5, insight cards: every threshold here is deterministic,
// plain-code detection - zero AI cost. AI is only ever used afterwards, to
// turn an already-computed finding into one readable sentence, and even
// that has a non-AI fallback (see phraseOrFallback) so a card never goes
// missing just because the model is unavailable/rate-limited.
const BRANCH_DROP_THRESHOLD_PCT = 15;
const BRANCH_DROP_MIN_BASELINE = 20; // ignore branches whose prior-week revenue was noise-level
const STALE_PRODUCT_DAYS = 30;
const STALE_PRODUCT_EXAMPLE_LIMIT = 3;
const INSIGHTS_CACHE_PREFIX = 'ai:insights';

export interface Insight {
  id: string;
  type: 'branch_sales_drop' | 'stale_products' | 'best_sales_day';
  severity: 'info' | 'warning';
  message: string;
  aiPhrased: boolean;
  data: unknown;
}

export interface InsightsResult {
  generatedAt: string;
  insights: Insight[];
  detectorErrors: string[];
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Seconds remaining until the next UTC midnight - "computed once/day", not a rolling 24h window. */
function secondsUntilNextUtcMidnight(): number {
  const now = new Date();
  const nextMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(60, Math.round((nextMidnight - now.getTime()) / 1000));
}

function startOfDayUtc(daysAgo: number): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

@Injectable()
export class InsightsService {
  constructor(
    private prisma: PrismaService,
    private ordersService: OrdersService,
    private gemini: GeminiClientService,
    private cache: RedisCacheService,
  ) {}

  async getInsights(tenantId: string): Promise<InsightsResult> {
    const cacheKey = `${INSIGHTS_CACHE_PREFIX}:${tenantId}:${todayKey()}`;
    const cached = await this.cache.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    const detectorErrors: string[] = [];
    const findings: Omit<Insight, 'message' | 'aiPhrased'>[] = [];

    const [branchDrop, staleProducts, bestDay] = await Promise.allSettled([
      this.detectBranchSalesDrop(tenantId),
      this.detectStaleProducts(tenantId),
      this.detectBestSalesDay(tenantId),
    ]);

    for (const [name, outcome] of [
      ['branch_sales_drop', branchDrop],
      ['stale_products', staleProducts],
      ['best_sales_day', bestDay],
    ] as const) {
      if (outcome.status === 'rejected') {
        detectorErrors.push(`${name}: ${outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)}`);
      } else if (outcome.value) {
        findings.push(outcome.value);
      }
    }

    const insights: Insight[] = await Promise.all(
      findings.map(async (f) => {
        const { message, aiPhrased } = await this.phraseOrFallback(f);
        return { ...f, message, aiPhrased };
      }),
    );

    const result: InsightsResult = { generatedAt: new Date().toISOString(), insights, detectorErrors };
    await this.cache.set(cacheKey, JSON.stringify(result), secondsUntilNextUtcMidnight());
    return result;
  }

  // --- Detectors: plain deterministic code, no AI, cheap DB queries only ---

  private async detectBranchSalesDrop(tenantId: string): Promise<Omit<Insight, 'message' | 'aiPhrased'> | null> {
    const [thisWeek, lastWeek] = await Promise.all([
      this.ordersService.getRevenueByBranch(tenantId, startOfDayUtc(7).toISOString(), new Date().toISOString()),
      this.ordersService.getRevenueByBranch(tenantId, startOfDayUtc(14).toISOString(), startOfDayUtc(7).toISOString()),
    ]);
    const lastByBranch = new Map(lastWeek.map((b) => [b.branchId, b.revenue]));

    let worst: { branchId: string; name: string; thisWeek: number; lastWeek: number; dropPct: number } | null = null;
    for (const b of thisWeek) {
      const last = lastByBranch.get(b.branchId) ?? 0;
      if (last < BRANCH_DROP_MIN_BASELINE) continue;
      const dropPct = ((last - b.revenue) / last) * 100;
      if (dropPct >= BRANCH_DROP_THRESHOLD_PCT && (!worst || dropPct > worst.dropPct)) {
        worst = { branchId: b.branchId, name: b.name, thisWeek: b.revenue, lastWeek: last, dropPct };
      }
    }
    // A branch with zero this-week revenue but real last-week revenue never
    // appears in `thisWeek` (groupBy only returns branches with orders in
    // range) - check separately so a full stop in sales isn't missed.
    for (const [branchId, last] of lastByBranch) {
      if (last < BRANCH_DROP_MIN_BASELINE) continue;
      if (thisWeek.some((b) => b.branchId === branchId)) continue;
      const dropPct = 100;
      if (!worst || dropPct > worst.dropPct) {
        const name = lastWeek.find((b) => b.branchId === branchId)?.name ?? 'Unknown branch';
        worst = { branchId, name, thisWeek: 0, lastWeek: last, dropPct };
      }
    }

    if (!worst) return null;
    return {
      id: `branch_sales_drop:${worst.branchId}`,
      type: 'branch_sales_drop',
      severity: 'warning',
      data: worst,
    };
  }

  private async detectStaleProducts(tenantId: string): Promise<Omit<Insight, 'message' | 'aiPhrased'> | null> {
    const cutoff = new Date(Date.now() - STALE_PRODUCT_DAYS * 24 * 60 * 60 * 1000);

    // Two separate aggregated subqueries, not two LEFT JOINs straight off
    // `products` - joining branch_inventory and order_items independently to
    // the same product row would fan out (Cartesian product) and inflate
    // both the stock sum and the sale count. See products.service.ts's
    // getProductBundle for the project's existing precedent of raw SQL for
    // this kind of multi-relation aggregate.
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; name: string; totalStock: bigint; lastSaleDate: Date | null }>
    >`
      SELECT p.id, p.name,
        COALESCE(stock.total, 0) AS "totalStock",
        sales."lastSaleDate" AS "lastSaleDate"
      FROM products p
      LEFT JOIN (
        SELECT "productId", SUM(quantity) AS total
        FROM branch_inventory
        WHERE "tenantId" = ${tenantId}
        GROUP BY "productId"
      ) stock ON stock."productId" = p.id
      LEFT JOIN (
        SELECT oi."productId", MAX(o."createdAt") AS "lastSaleDate"
        FROM order_items oi
        JOIN orders o ON o.id = oi."orderId"
        WHERE o."tenantId" = ${tenantId} AND o.status = 'COMPLETED'
        GROUP BY oi."productId"
      ) sales ON sales."productId" = p.id
      WHERE p."tenantId" = ${tenantId} AND p."isActive" = true
        AND COALESCE(stock.total, 0) > 0
        AND (sales."lastSaleDate" IS NULL OR sales."lastSaleDate" < ${cutoff})
      ORDER BY sales."lastSaleDate" ASC NULLS FIRST
      LIMIT 50
    `;

    if (rows.length === 0) return null;

    const now = Date.now();
    const examples = rows.slice(0, STALE_PRODUCT_EXAMPLE_LIMIT).map((r) => ({
      name: r.name,
      stock: Number(r.totalStock),
      daysSinceLastSale: r.lastSaleDate ? Math.floor((now - r.lastSaleDate.getTime()) / 86_400_000) : null,
    }));

    return {
      id: 'stale_products',
      type: 'stale_products',
      severity: 'info',
      data: { count: rows.length, thresholdDays: STALE_PRODUCT_DAYS, examples },
    };
  }

  private async detectBestSalesDay(tenantId: string): Promise<Omit<Insight, 'message' | 'aiPhrased'> | null> {
    const trend = await this.ordersService.getRevenueTrend(
      tenantId,
      undefined,
      startOfDayUtc(6).toISOString(),
      new Date().toISOString(),
    );
    if (trend.length === 0) return null;
    const best = trend.reduce((a, b) => (b.revenue > a.revenue ? b : a));
    if (best.revenue <= 0) return null;

    return {
      id: `best_sales_day:${best.date}`,
      type: 'best_sales_day',
      severity: 'info',
      data: best,
    };
  }

  // --- Phrasing: AI turns a finding into a sentence; falls back to a plain template on any failure ---

  private async phraseOrFallback(
    finding: Omit<Insight, 'message' | 'aiPhrased'>,
  ): Promise<{ message: string; aiPhrased: boolean }> {
    const systemPrompt = `You turn a piece of structured retail-business insight data into ONE short, direct sentence for a busy business owner, in the same plain style as: "Main Branch's sales dropped 22% this week compared to last week ($1,200 vs $1,540)." No preamble, no markdown, just the sentence. Use the specific numbers/names given.`;
    try {
      const text = await this.gemini.generateText(systemPrompt, `Type: ${finding.type}\nData: ${JSON.stringify(finding.data)}`);
      if (text) return { message: text, aiPhrased: true };
    } catch (e) {
      this.gemini.logError(`insight-phrase:${finding.type}`, e);
    }
    return { message: this.templateFallback(finding), aiPhrased: false };
  }

  /** Never AI, never fails - guarantees a card always has readable text even with no AI access at all. */
  private templateFallback(finding: Omit<Insight, 'message' | 'aiPhrased'>): string {
    switch (finding.type) {
      case 'branch_sales_drop': {
        const d = finding.data as { name: string; thisWeek: number; lastWeek: number; dropPct: number };
        return `${d.name}'s sales dropped ${d.dropPct.toFixed(0)}% this week vs last week (${d.thisWeek.toFixed(2)} vs ${d.lastWeek.toFixed(2)}).`;
      }
      case 'stale_products': {
        const d = finding.data as { count: number; thresholdDays: number; examples: { name: string; stock: number }[] };
        const names = d.examples.map((e) => e.name).join(', ');
        return `${d.count} product${d.count === 1 ? '' : 's'} haven't sold in ${d.thresholdDays}+ days, including ${names}.`;
      }
      case 'best_sales_day': {
        const d = finding.data as { date: string; revenue: number; transactionCount: number };
        return `${d.date} was this week's biggest sales day, with ${d.revenue.toFixed(2)} from ${d.transactionCount} transactions.`;
      }
    }
  }
}
