// Milestone 5: the fixed set of ~6 question categories the chatbot
// supports. Adding a 7th later means adding one entry here plus one case in
// ai-dashboard.service.ts's dispatch switch - nothing else changes.
export const AI_CATEGORIES = [
  'lowest_stock',
  'top_products',
  'revenue_summary',
  'sales_by_payment_method',
  'sales_by_branch',
  'staff_performance',
] as const;

export type AiCategory = (typeof AI_CATEGORIES)[number];

export const CATEGORY_DESCRIPTIONS: Record<AiCategory, string> = {
  lowest_stock: 'Which single product currently has the least stock on hand, across all branches.',
  top_products: 'The best-selling products by revenue over a date range.',
  revenue_summary: 'Total sales revenue and transaction count over a date range.',
  sales_by_payment_method: 'Revenue broken down by Cash/Card/Bank/Credit over a date range.',
  sales_by_branch: 'Revenue broken down per branch over a date range.',
  staff_performance: 'Which cashier/staff member sold the most, by revenue, over a date range.',
};

export interface ClassificationResult {
  category: AiCategory | 'unknown';
  fromDate?: string;
  toDate?: string;
  branchName?: string;
  limit?: number;
}

/**
 * Thrown when the classification call to Gemini itself fails or returns
 * something we can't trust (network error, quota exhaustion, malformed
 * JSON) - as opposed to the call succeeding and the model genuinely
 * returning category: "unknown". These two cases must never be conflated:
 * one means "the model doesn't support this question", the other means
 * "we couldn't ask the model at all right now". Found 2026-08-13: a 20/day
 * free-tier quota cap was silently producing the former message for the
 * latter situation, which reads to a business owner as "this feature can't
 * do that" when the truth is "try again later".
 */
export class AiUnavailableError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'AiUnavailableError';
    if (cause !== undefined) this.cause = cause;
  }
}
