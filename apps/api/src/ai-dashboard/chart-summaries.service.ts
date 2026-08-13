import { Injectable } from '@nestjs/common';
import { OrdersService } from '../orders/orders.service';
import { GeminiClientService } from './gemini-client.service';
import { RedisCacheService } from '../common/redis-cache.service';

// Milestone 5, chart summaries: one short AI paragraph per existing
// dashboard chart, computed once/day and cached - never per page load. Data
// pulled from the exact same OrdersService methods the charts themselves
// already call (RevenueTrendChart, TopProductsChart, HourlySalesHeatmap,
// BranchComparisonChart, PaymentMethodDonut in apps/web), so this can never
// disagree with what the admin is actually looking at.
const CHART_SUMMARY_RANGE_DAYS = 30;
const CHART_SUMMARY_CACHE_PREFIX = 'ai:chartsummary';

export type ChartKey = 'revenue_trend' | 'top_products' | 'hourly_heatmap' | 'branch_comparison' | 'payment_breakdown';

export interface ChartSummary {
  chart: ChartKey;
  summary: string;
  aiPhrased: boolean;
}

export interface ChartSummariesResult {
  generatedAt: string;
  rangeDays: number;
  summaries: ChartSummary[];
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function secondsUntilNextUtcMidnight(): number {
  const now = new Date();
  const nextMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(60, Math.round((nextMidnight - now.getTime()) / 1000));
}

const CHART_LABELS: Record<ChartKey, string> = {
  revenue_trend: 'daily revenue trend over the last 30 days',
  top_products: 'top-selling products by revenue over the last 30 days',
  hourly_heatmap: 'revenue by hour of day over the last 30 days (UTC hours - see the comment on getChartData)',
  branch_comparison: 'revenue per branch over the last 30 days',
  payment_breakdown: 'revenue split by payment method over the last 30 days',
};

@Injectable()
export class ChartSummariesService {
  constructor(
    private ordersService: OrdersService,
    private gemini: GeminiClientService,
    private cache: RedisCacheService,
  ) {}

  async getChartSummaries(tenantId: string): Promise<ChartSummariesResult> {
    const cacheKey = `${CHART_SUMMARY_CACHE_PREFIX}:${tenantId}:${todayKey()}`;
    const cached = await this.cache.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    const data = await this.getChartData(tenantId);
    const chartKeys = Object.keys(CHART_LABELS) as ChartKey[];
    const summaries = await Promise.all(
      chartKeys.map(async (key) => {
        const { summary, aiPhrased } = await this.phraseOrFallback(key, data[key]);
        return { chart: key, summary, aiPhrased };
      }),
    );

    const result: ChartSummariesResult = {
      generatedAt: new Date().toISOString(),
      rangeDays: CHART_SUMMARY_RANGE_DAYS,
      summaries,
    };
    await this.cache.set(cacheKey, JSON.stringify(result), secondsUntilNextUtcMidnight());
    return result;
  }

  // Deliberately UTC (tzOffsetMinutes omitted) - unlike the live charts,
  // which use the viewer's own browser timezone, this result is cached once
  // per tenant per day and shared across every admin who opens the
  // dashboard that day. Baking one viewer's timezone into a shared cache
  // entry would make the summary quietly wrong for anyone else, so this
  // documents UTC explicitly (see CHART_LABELS above) rather than
  // pretending to a precision it doesn't have. A per-viewer-accurate
  // version would need per-timezone cache keys - not worth the complexity
  // for a one-paragraph "roughly what's going on" summary.
  private async getChartData(tenantId: string) {
    const toDate = new Date().toISOString();
    const fromDate = new Date(Date.now() - CHART_SUMMARY_RANGE_DAYS * 24 * 60 * 60 * 1000).toISOString();

    const [revenueTrend, topProducts, hourlyHeatmap, branchComparison, summary] = await Promise.all([
      this.ordersService.getRevenueTrend(tenantId, undefined, fromDate, toDate),
      this.ordersService.getTopProducts(tenantId, undefined, fromDate, toDate, 5),
      this.ordersService.getHourlySales(tenantId, undefined, fromDate, toDate),
      this.ordersService.getRevenueByBranch(tenantId, fromDate, toDate),
      this.ordersService.getSalesSummary(tenantId, undefined, fromDate, toDate),
    ]);

    return {
      revenue_trend: revenueTrend,
      top_products: topProducts,
      hourly_heatmap: hourlyHeatmap.filter((h) => h.revenue > 0),
      branch_comparison: branchComparison,
      payment_breakdown: summary.byPaymentMethod,
    } satisfies Record<ChartKey, unknown>;
  }

  private async phraseOrFallback(chart: ChartKey, data: unknown): Promise<{ summary: string; aiPhrased: boolean }> {
    const systemPrompt = `You write ONE short paragraph (2-3 sentences max) summarizing a retail business chart's data for a busy business owner. Plain language, specific numbers, no markdown, no preamble like "Looking at the data". If the data is empty, say plainly that there's no activity in this period yet.`;
    try {
      const text = await this.gemini.generateText(
        systemPrompt,
        `Chart: ${CHART_LABELS[chart]}\nData: ${JSON.stringify(data)}`,
      );
      if (text) return { summary: text, aiPhrased: true };
    } catch (e) {
      this.gemini.logError(`chart-summary:${chart}`, e);
    }
    return { summary: this.templateFallback(chart, data), aiPhrased: false };
  }

  /** Never AI, never fails - a chart summary panel is never blank just because the model is unavailable. */
  private templateFallback(chart: ChartKey, data: unknown): string {
    switch (chart) {
      case 'revenue_trend': {
        const rows = data as { date: string; revenue: number }[];
        if (rows.length === 0) return 'No sales recorded in this period yet.';
        const total = rows.reduce((s, r) => s + r.revenue, 0);
        return `Total revenue over the last ${CHART_SUMMARY_RANGE_DAYS} days was ${total.toFixed(2)} across ${rows.length} day(s) with sales.`;
      }
      case 'top_products': {
        const rows = data as { name: string; revenue: number }[];
        if (rows.length === 0) return 'No product sales recorded in this period yet.';
        const top = rows[0];
        return `The top-selling product was ${top.name}, generating ${top.revenue.toFixed(2)} in revenue.`;
      }
      case 'hourly_heatmap': {
        const rows = data as { hour: number; revenue: number }[];
        if (rows.length === 0) return 'No hourly sales activity recorded in this period yet.';
        const busiest = rows.reduce((a, b) => (b.revenue > a.revenue ? b : a));
        return `The busiest hour was ${busiest.hour}:00 UTC, with ${busiest.revenue.toFixed(2)} in revenue.`;
      }
      case 'branch_comparison': {
        const rows = data as { name: string; revenue: number }[];
        if (rows.length === 0) return 'No branch sales recorded in this period yet.';
        const top = rows[0];
        return `${top.name} led all branches with ${top.revenue.toFixed(2)} in revenue over the period.`;
      }
      case 'payment_breakdown': {
        const entries = Object.entries(data as Record<string, number>);
        if (entries.length === 0) return 'No payments recorded in this period yet.';
        const [method, amount] = entries.reduce((a, b) => (b[1] > a[1] ? b : a));
        return `${method} was the most-used payment method, accounting for ${amount.toFixed(2)} in revenue.`;
      }
    }
  }
}
