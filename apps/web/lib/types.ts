export interface Product {
  id: string;
  tenantId: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  unitPrice: string;
  // UI-CRIT-06: weighted-average cost, recalculated on every PO receipt.
  costPrice: string;
  category: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  // Only present when `GET /products` is called with a `branchId` (POS checkout search).
  stockQuantity?: number;
  // Tax build (Tier 1): null = untaxed (the default for every product
  // until explicitly assigned a rate).
  taxRateId?: string | null;
  taxRate?: TaxRate | null;
}

// Tax build (Tier 1)
export interface TaxRate {
  id: string;
  tenantId: string;
  name: string;
  rate: string;
  isActive: boolean;
  createdAt: string;
}

// Multi-currency build (Tier 2/3 #4): a tenant-configured ALTERNATE
// currency accepted as CASH at checkout, e.g. rateToBase="13500" meaning
// 1 unit of the tenant's own base currency (Tenant.currency) = 13,500 of
// this currency.
export interface CurrencyRate {
  id: string;
  tenantId: string;
  currencyCode: string;
  rateToBase: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TaxReportRateRow {
  taxRateId: string;
  taxRateName: string;
  ratePct: number;
  taxableSales: number;
  taxCollected: number;
  taxReversedByReturns: number;
  netTax: number;
}

export interface TaxReport {
  fromDate: string;
  toDate: string;
  netTaxPayable: number;
  byRate: TaxReportRateRow[];
}

export interface PaginatedProducts {
  data: Product[];
  total: number;
  page: number;
  pageSize: number;
}

export type ImportJobStatus =
  | "not found"
  | "waiting"
  | "waiting-children"
  | "prioritized"
  | "active"
  | "delayed"
  | "completed"
  | "failed";

export interface ImportJobResult {
  processedCount: number;
  // Tier 4 #1 follow-up: a duplicate-SKU row that only seeded an *existing*
  // product's branch stock (re-running against a second branch) used to be
  // folded into processedCount as if it were a new product - tracked
  // separately now so a run that's 100% stock-seeding doesn't look
  // identical to "nothing happened" on the summary screen.
  stockUpdatedCount: number;
  errorCount: number;
}

export interface ImportStatus {
  jobId?: string;
  status: ImportJobStatus;
  progress?: number;
  result?: ImportJobResult;
  failedReason?: string;
}

export interface UnitOfMeasure {
  id: string;
  name: string;
  conversionToBase: string;
  isBaseUnit: boolean;
}

export interface ProductBatch {
  id: string;
  batchNumber: string;
  quantity: number;
  expiryDate: string | null;
  receivedAt: string;
}

export interface ProductSerial {
  id: string;
  serialNumber: string;
  status: "IN_STOCK" | "SOLD" | "RETURNED" | "TRANSFERRED";
  branchId: string;
}

export interface Till {
  id: string;
  branchId: string;
  label: string;
}

export type MovementType =
  | "PURCHASE"
  | "SALE"
  | "ADJUSTMENT"
  | "RETURN"
  | "TRANSFER_IN"
  | "TRANSFER_OUT";

export interface InventoryRow {
  id: string;
  branchId: string;
  productId: string;
  quantity: number;
  product: Product;
}

export interface PaginatedInventory {
  data: InventoryRow[];
  total: number;
  page: number;
  pageSize: number;
}

/** Shape returned by GET /inventory/product/:productId/branches. */
export interface CrossBranchStock {
  product: { id: string; name: string; sku: string | null; barcode: string | null };
  branches: { branchId: string; branchName: string; quantity: number }[];
  totalQuantity: number;
}

export type TenantStatus = "PENDING" | "ACTIVE" | "SUSPENDED";

/** Shape returned by GET /admin/tenants (a deliberately narrow `select`). */
export interface TenantSummary {
  id: string;
  name: string;
  subdomain: string;
  status: TenantStatus;
  planName: string | null;
  currency: string;
  createdAt: string;
  approvedAt: string | null;
  /** Section 6.6: non-null once a real access period has been granted. */
  subscriptionEnd: string | null;
}

/** Shape returned by GET /admin/tenants/:id - the full row plus branches and tills. */
export interface TenantDetail {
  id: string;
  name: string;
  subdomain: string;
  status: TenantStatus;
  planName: string | null;
  currency: string;
  approvedAt: string | null;
  approvedBy: string | null;
  subscriptionStart: string | null;
  subscriptionEnd: string | null;
  createdAt: string;
  updatedAt: string;
  branches: (Branch & { location: string | null; createdAt: string })[];
}

/** Shape returned by GET /admin/tenants/demo - Section 6.5's "Demo Businesses" tab. */
export interface DemoTenant {
  id: string;
  name: string;
  subdomain: string;
  status: TenantStatus;
  planName: string | null;
  currency: string;
  trialEndsAt: string | null;
  subscriptionStart: string | null;
  subscriptionEnd: string | null;
  upgradeRequestedAt: string | null;
  requestedAccessMonths: number | null;
  createdAt: string;
}

export interface Branch {
  id: string;
  name: string;
  location: string | null;
  tills: Till[];
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  idNumber: string | null;
  address: string | null;
  creditLimit: string;
  isActive: boolean;
  createdAt: string;
}

export interface CustomerDetail extends Customer {
  currentBalance: string | number;
}

export interface PaginatedCustomers {
  data: Customer[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CustomerLedgerEntry {
  id: string;
  direction: "DEBIT" | "CREDIT";
  amount: string;
  runningBalance: string;
  paymentMethod: RealPaymentMethod | null;
  note: string | null;
  createdAt: string;
  order: { id: string } | null;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  contactPerson: string | null;
  paymentTerms: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface SupplierDetail extends Supplier {
  currentBalance: string | number;
}

export type PurchaseOrderStatus = "DRAFT" | "SENT" | "RECEIVED" | "CANCELLED";

export interface PurchaseOrderWithItems {
  id: string;
  tenantId: string;
  branchId: string;
  supplierId: string;
  status: PurchaseOrderStatus;
  totalAmount: string;
  createdBy: string;
  createdAt: string;
  // Sequential numbering build (Tier 2/3 #1): "PO-000045", gapless per
  // tenant, assigned once at creation and kept forever (including through
  // CANCELLED). Nullable in the type only for defensive schema fidelity -
  // every real row has one after the backfill migration.
  poNumber: string | null;
  branch: Branch | null;
  supplier: Supplier | null;
  items: {
    id: string;
    productId: string;
    quantity: number;
    // Section 4.5: cost may be left blank at creation time, filled in later
    // at receive time.
    unitCost: string | null;
    subtotal: string | null;
    product: Product | null;
  }[];
}

export type ReturnStatus = "PENDING" | "APPROVED" | "REJECTED" | "COMPLETED";

export interface ReturnWithItems {
  id: string;
  tenantId: string;
  orderId: string;
  branchId: string;
  reason: string;
  status: ReturnStatus;
  // Tax build (Tier 1): subtotal/taxAmount default to 0/totalAmount on any
  // return predating this feature (see the schema backfill) - always safe
  // to read.
  subtotal: string;
  taxAmount: string;
  totalAmount: string;
  processedBy: string;
  createdAt: string;
  order: Order | null;
  branch: Branch | null;
  items: {
    id: string;
    productId: string;
    quantity: number;
    unitPrice: string;
    subtotal: string;
    taxAmount: string;
    restocked: boolean;
    product: Product | null;
  }[];
}

export interface SupplierLedgerEntry {
  id: string;
  direction: "DEBIT" | "CREDIT";
  amount: string;
  runningBalance: string;
  paymentMethod: RealPaymentMethod | null;
  note: string | null;
  createdAt: string;
  purchaseOrderId: string | null;
}

export interface LoyaltyAccount {
  id: string;
  customerId: string;
  pointsBalance: number;
}

/** Shape returned by GET /loyalty/rates - plain decimals, not currency-formatted. */
export interface LoyaltyRates {
  earnRate: number;
  redeemRate: number;
}

export interface LoyaltyTransaction {
  id: string;
  points: number;
  reason: string;
  createdAt: string;
  orderId: string | null;
}

export type RealPaymentMethod = "CASH" | "CARD" | "BANK" | "CREDIT";

export type GiftCardStatus = "ACTIVE" | "REDEEMED" | "EXPIRED" | "CANCELLED";

export interface GiftCard {
  id: string;
  code: string;
  customerId?: string | null;
  initialValue?: string;
  currentBalance: string;
  status: GiftCardStatus;
  expiryDate: string | null;
  createdAt?: string;
}

export interface GiftCardTransaction {
  id: string;
  giftCardId: string;
  orderId: string | null;
  amount: string;
  balanceAfter: string;
  createdBy: string;
  createdAt: string;
}

export type ChequeStatus = "PENDING" | "CLEARED" | "BOUNCED";
export type ChequeRelatedType = "CUSTOMER_PAYMENT" | "SUPPLIER_PAYMENT";

export interface Cheque {
  id: string;
  chequeNumber: string;
  bankName: string;
  amount: string;
  status: ChequeStatus;
  relatedType: ChequeRelatedType;
  customerId: string | null;
  supplierId: string | null;
  issuedDate: string;
  clearedDate: string | null;
  createdBy: string;
  createdAt: string;
}

export type PromotionType = "BOGO" | "PERCENTAGE_DISCOUNT" | "FIXED_DISCOUNT" | "TIERED";

export interface Promotion {
  id: string;
  name: string;
  type: PromotionType;
  productId: string | null;
  minQuantity: number | null;
  discountValue: string;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  createdAt: string;
  product: Product | null;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: UserRoleName;
  isActive: boolean;
  branchId: string | null;
  branch: { id: string; name: string } | null;
  createdAt: string;
  /** Only present on the response from inviting a new staff member. */
  tempPassword?: string;
  /** Section 2.2: true when `email` above is a generated Staff ID
   *  (no real email was given), not an actual email address. */
  usedGeneratedId?: boolean;
  /** Section 2 (Ex-Staff): non-null = permanently deleted, shown in the
   *  Ex-Staff tab instead of the active Staff list. */
  deletedAt: string | null;
}

export type UserRoleName = "SUPER_ADMIN" | "ADMIN" | "MANAGER" | "CASHIER";

export interface SalesSummary {
  totalSales: number;
  transactionCount: number;
  byPaymentMethod: Record<string, number>;
}

// UI-CRIT-01 (analytics dashboard) response shapes.
export interface RevenueTrendPoint {
  date: string; // YYYY-MM-DD
  revenue: number;
  transactionCount: number;
}

export interface TopProduct {
  productId: string;
  name: string;
  revenue: number;
  quantitySold: number;
}

export interface HourlySalesBucket {
  hour: number; // 0-23
  revenue: number;
  transactionCount: number;
}

export interface BranchRevenue {
  branchId: string;
  name: string;
  revenue: number;
  transactionCount: number;
}

// UI-CRIT-06 (cost price / gross margin / COGS tracking) response shapes.
export interface CogsSummary {
  revenue: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number;
}

export interface ValuationItem {
  productId: string;
  name: string;
  quantity: number;
  costPrice: number;
  value: number;
}

export interface InventoryValuation {
  items: ValuationItem[];
  totalValue: number;
}

export interface LowStockItem {
  id: string;
  branchId: string;
  productId: string;
  quantity: number;
  product: Product;
}

export type TransferStatus = "PENDING" | "IN_TRANSIT" | "COMPLETED" | "CANCELLED";

export interface StockTransfer {
  id: string;
  fromBranchId: string;
  toBranchId: string;
  productId: string;
  quantity: number;
  status: TransferStatus;
  initiatedAt: string;
  product: Product | null;
  fromBranch: { id: string; name: string } | null;
  toBranch: { id: string; name: string } | null;
}

export type QuotationStatus = "DRAFT" | "SENT" | "CONVERTED" | "EXPIRED";

export interface QuotationWithItems {
  id: string;
  branchId: string;
  customerId: string | null;
  status: QuotationStatus;
  totalAmount: string;
  convertedOrderId: string | null;
  createdAt: string;
  customer: Customer | null;
  items: {
    id: string;
    productId: string;
    quantity: number;
    unitPrice: string;
    subtotal: string;
    product: Product | null;
  }[];
}

export interface OrderWithItems extends Order {
  items: {
    id: string;
    quantity: number;
    unitPrice: string;
    subtotal: string;
    taxAmount: string;
    product: Product | null;
  }[];
}

export interface PaginatedOrders {
  data: OrderWithItems[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Order {
  id: string;
  tenantId: string;
  branchId: string;
  tillId: string;
  cashierId: string;
  /** "Processed by" (Order History) - just the name, kept minimal. Always
   *  present (cashierId is required and users are never hard-deleted),
   *  but only returned by GET /orders, not every endpoint that returns
   *  an Order - optional so those callers don't need a fake value. */
  cashier?: { name: string };
  customerId: string | null;
  status: string;
  paymentMethod: RealPaymentMethod;
  // Tax build (Tier 1): subtotal/taxAmount default to 0/totalAmount on any
  // order predating this feature (see the schema backfill) - always safe
  // to read, never undefined.
  subtotal: string;
  taxAmount: string;
  totalAmount: string;
  // Sequential numbering build (Tier 2/3 #1): "INV-000123", gapless per
  // tenant, assigned once at creation and kept forever (including through
  // voided). Nullable in the type only for defensive schema fidelity -
  // every real row has one after the backfill migration.
  orderNumber: string | null;
  // Multi-currency build (Tier 2/3 #4): all three null (the default) means
  // paid in the tenant's own base currency - totalAmount above already IS
  // that figure, nothing about it changes. Populated only when a cashier
  // tendered CASH in a different, tenant-configured currency.
  tenderedCurrency: string | null;
  exchangeRateUsed: string | null;
  tenderedAmountInCurrency: string | null;
  createdAt: string;
  voidedAt?: string | null;
  voidedBy?: string | null;
  voidReason?: string | null;
}

export type AccountType = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
export type LedgerDirection = "DEBIT" | "CREDIT";

export interface ChartOfAccount {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  createdAt: string;
}

export interface JournalEntryLine {
  id: string;
  direction: LedgerDirection;
  amount: string;
  account: ChartOfAccount;
}

export interface JournalEntryWithLines {
  id: string;
  referenceType: string;
  referenceId: string;
  description: string;
  createdBy: string;
  createdAt: string;
  lines: JournalEntryLine[];
}

export interface TrialBalanceRow {
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  totalDebits: number;
  totalCredits: number;
  balance: number;
}

// UI-CRIT-02 financial statements.
export interface StatementLine {
  code: string;
  name: string;
  amount: number;
}

export interface IncomeStatement {
  fromDate: string;
  toDate: string;
  revenue: { lines: StatementLine[]; total: number };
  cogs: number;
  grossProfit: number;
  expenses: { lines: StatementLine[]; total: number };
  netProfit: number;
}

export interface BalanceSheet {
  asOfDate: string;
  assets: { lines: StatementLine[]; total: number };
  liabilities: { lines: StatementLine[]; total: number };
  equity: { lines: StatementLine[]; total: number };
  totalLiabilitiesAndEquity: number;
}

export interface CashFlowStatement {
  fromDate: string;
  toDate: string;
  operating: number;
  investing: number;
  financing: number;
  netChange: number;
  beginningCash: number;
  endingCash: number;
}

export type DepreciationMethod = "STRAIGHT_LINE" | "NONE";

export interface FixedAsset {
  id: string;
  branchId: string;
  name: string;
  purchasePrice: string;
  purchaseDate: string;
  depreciationMethod: DepreciationMethod;
  usefulLifeMonths: number | null;
  currentValue: string;
  isActive: boolean;
  createdAt: string;
}

export interface FiscalPeriod {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isClosed: boolean;
  closedAt: string | null;
  closedBy: string | null;
  createdAt: string;
}

export interface BankStatementEntry {
  id: string;
  accountId: string;
  date: string;
  description: string;
  amount: string;
  isReconciled: boolean;
  matchedEntryId: string | null;
  account: ChartOfAccount;
}

export interface Budget {
  id: string;
  accountId: string;
  periodName: string;
  amount: string;
  createdAt: string;
  account: ChartOfAccount;
}

export interface BudgetVariance {
  accountId: string;
  periodName: string;
  budgeted: number;
  actual: number;
  variance: number;
}

export type RecurringFrequency = "WEEKLY" | "MONTHLY" | "YEARLY";

export interface RecurringTransaction {
  id: string;
  accountId: string;
  description: string;
  amount: string;
  frequency: RecurringFrequency;
  nextRunDate: string;
  isActive: boolean;
  account: ChartOfAccount;
}

// LOW-01
export interface AuditLogEntry {
  id: string;
  tenantId: string | null;
  userId: string;
  action: string;
  tableName: string;
  recordId: string;
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; name: string; email: string } | null;
}

export interface PaginatedAuditLog {
  data: AuditLogEntry[];
  total: number;
  page: number;
  pageSize: number;
}

// Milestone 5 (AI Dashboard)

export type AiAskStatus = "ok" | "unsupported" | "unavailable";

export interface AiAskResponse {
  answer: string;
  category: string | null;
  status: AiAskStatus;
}

export interface AiChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  status?: AiAskStatus;
}

export type InsightType = "branch_sales_drop" | "stale_products" | "best_sales_day";

export interface AiInsight {
  id: string;
  type: InsightType;
  severity: "info" | "warning";
  message: string;
  aiPhrased: boolean;
  data: unknown;
}

export interface AiInsightsResponse {
  generatedAt: string;
  insights: AiInsight[];
  detectorErrors: string[];
}

export type ChartSummaryKey =
  | "revenue_trend"
  | "top_products"
  | "hourly_heatmap"
  | "branch_comparison"
  | "payment_breakdown";

export interface AiChartSummary {
  chart: ChartSummaryKey;
  summary: string;
  aiPhrased: boolean;
}

export interface AiChartSummariesResponse {
  generatedAt: string;
  rangeDays: number;
  summaries: AiChartSummary[];
}
