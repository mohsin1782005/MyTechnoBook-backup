// Default Prisma $transaction() options for this app. The DB connection runs through
// Supabase's session-pooler over a high-latency link, so the default 5s timeout is too
// tight for multi-step transactions (order/quotation/transfer/PO flows with several
// sequential round trips plus nested ledger + journal writes).
export const TRANSACTION_OPTIONS = {
  maxWait: 10000,
  timeout: 20000,
};
