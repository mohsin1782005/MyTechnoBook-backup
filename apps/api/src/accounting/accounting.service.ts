import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';

const DEFAULT_CHART_OF_ACCOUNTS: { code: string; name: string; type: string }[] = [
  { code: '1000', name: 'Cash', type: 'ASSET' },
  { code: '1010', name: 'Bank', type: 'ASSET' },
  { code: '1020', name: 'Accounts Receivable', type: 'ASSET' },
  { code: '1030', name: 'Inventory', type: 'ASSET' },
  { code: '2000', name: 'Accounts Payable', type: 'LIABILITY' },
  { code: '3000', name: "Owner's Equity", type: 'EQUITY' },
  { code: '4000', name: 'Sales Revenue', type: 'REVENUE' },
  { code: '5000', name: 'Cost of Goods Sold', type: 'EXPENSE' },
  { code: '5010', name: 'Rent Expense', type: 'EXPENSE' },
  { code: '5020', name: 'Utilities Expense', type: 'EXPENSE' },
  { code: '5030', name: 'Salaries Expense', type: 'EXPENSE' },
  { code: '5040', name: 'Office Supplies Expense', type: 'EXPENSE' },
  { code: '5050', name: 'Miscellaneous Expense', type: 'EXPENSE' },
  { code: '1040', name: 'Accumulated Depreciation', type: 'ASSET' },
  { code: '5060', name: 'Depreciation Expense', type: 'EXPENSE' },
  { code: '2020', name: 'Gift Card Clearing', type: 'LIABILITY' },
  { code: '2030', name: 'Loyalty Points Clearing', type: 'LIABILITY' },
  // Tax build (Tier 1): every taxed sale credits this, every taxed return
  // debits it (see orders.service.ts/returns.service.ts) - tracks what's
  // actually owed to the tax authority, separate from revenue. Re-running
  // the idempotent seed endpoint backfills this onto every existing
  // tenant, same pattern as 1040/5060/2020/2030 before it.
  { code: '2010', name: 'Tax Payable', type: 'LIABILITY' },
  // Opening balances build (Tier 1): the plug account every opening-balance
  // entry balances against - standard accounting term (this is literally
  // what QuickBooks/Xero call it), used exactly once per account/customer/
  // supplier balance entered at setup time, then normally left alone. Not
  // code '3900' - that code is already used as a purely virtual, never-
  // persisted line label inside getBalanceSheet's "Retained Earnings
  // (computed)" output, so reusing it here would collide with an unrelated
  // meaning on the same screen.
  { code: '3100', name: 'Opening Balance Equity', type: 'EQUITY' },
];

type JournalLineInput = {
  accountCode: string;
  direction: 'DEBIT' | 'CREDIT';
  amount: number;
};

type PrismaTx = Prisma.TransactionClient;

@Injectable()
export class AccountingService {
  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService,
  ) {}

  async seedChartOfAccounts(tenantId: string) {
    const existing = await this.prisma.chartOfAccount.findMany({
      where: { tenantId },
      select: { code: true },
    });
    const existingCodes = new Set(existing.map((a) => a.code));

    const toCreate = DEFAULT_CHART_OF_ACCOUNTS.filter(
      (a) => !existingCodes.has(a.code),
    );

    if (toCreate.length === 0) {
      return { success: true, message: 'Chart of accounts already seeded', created: 0 };
    }

    await this.prisma.chartOfAccount.createMany({
      data: toCreate.map((a) => ({
        tenantId,
        code: a.code,
        name: a.name,
        type: a.type as any,
      })),
    });

    return { success: true, message: 'Chart of accounts seeded', created: toCreate.length };
  }

  async getChartOfAccounts(tenantId: string) {
    return this.prisma.chartOfAccount.findMany({
      where: { tenantId },
      orderBy: { code: 'asc' },
    });
  }

  // Section 3.1: branchId comes from the controller, which - for a
  // MANAGER - is auto-pinned to their own branch by BranchScopeGuard when
  // omitted (same mechanism every other branch-filterable GET in this app
  // already uses). ADMIN never gets auto-pinned, so branchId stays
  // undefined for them and this returns tenant-wide, unchanged. Entries
  // with no branch (cheques, recurring transactions, manual corrections)
  // are excluded when branchId is set - not "their branch's data".
  async getJournalEntries(tenantId: string, referenceType?: string, branchId?: string) {
    return this.prisma.journalEntry.findMany({
      where: {
        tenantId,
        ...(referenceType && { referenceType: referenceType as any }),
        ...(branchId && { branchId }),
      },
      include: { lines: { include: { account: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getTrialBalance(tenantId: string) {
    const accounts = await this.prisma.chartOfAccount.findMany({
      where: { tenantId },
      include: { lines: true },
      orderBy: { code: 'asc' },
    });

    return accounts.map((account) => {
      const totalDebits = account.lines
        .filter((l) => l.direction === 'DEBIT')
        .reduce((sum, l) => sum + Number(l.amount), 0);
      const totalCredits = account.lines
        .filter((l) => l.direction === 'CREDIT')
        .reduce((sum, l) => sum + Number(l.amount), 0);

      return {
        accountCode: account.code,
        accountName: account.name,
        accountType: account.type,
        totalDebits,
        totalCredits,
        balance: totalDebits - totalCredits,
      };
    });
  }

  async createJournalEntry(
    tenantId: string,
    referenceType: string,
    referenceId: string,
    description: string,
    createdBy: string,
    lines: JournalLineInput[],
    tx?: PrismaTx,
    // Section 3.1: optional, trailing so every existing call site is
    // unaffected - only passed by callers whose originating record
    // actually has a branch (orders, returns, purchase orders, fixed
    // asset depreciation). Left undefined (-> null) for genuinely
    // tenant-wide entries (cheques, recurring transactions, manual
    // corrections) - nothing forces a branch onto those.
    branchId?: string,
    // Period-locking build (Tier 2/3 #3): the transaction date this entry
    // is dated as - defaults to now(), so every existing call site (all
    // ~20 of them, none pass this) is byte-identical to before. Reused as
    // this row's own `createdAt` (see below) rather than adding a parallel
    // "transaction date" column - this schema has never distinguished
    // "when it happened" from "when the row was created" for any table
    // (Order.createdAt, Return.createdAt, etc. all serve both purposes
    // already), so a separate field here would be the one inconsistent
    // exception. Only two callers ever pass a real value for this:
    // createCorrectionEntry (an ADMIN-supplied backdate) and
    // OpeningBalancesService (wiring its pre-existing but previously
    // decorative asOfDate through for real) - both already gated
    // ADMIN-only, so backdating power is confined to the same tier that
    // already had "edit the books directly" authority.
    entryDate?: Date,
  ) {
    const client = tx ?? this.prisma;
    const effectiveDate = entryDate ?? new Date();

    if (lines.length < 2) {
      throw new BadRequestException('A journal entry needs at least two lines');
    }

    const totalDebits = lines
      .filter((l) => l.direction === 'DEBIT')
      .reduce((sum, l) => sum + l.amount, 0);
    const totalCredits = lines
      .filter((l) => l.direction === 'CREDIT')
      .reduce((sum, l) => sum + l.amount, 0);

    if (Math.round(totalDebits * 100) !== Math.round(totalCredits * 100)) {
      throw new BadRequestException(
        `Journal entry is not balanced: debits ${totalDebits} vs credits ${totalCredits}`,
      );
    }

    // Period-locking build (Tier 2/3 #3): this is the single choke point
    // every financial posting in the app already goes through (orders,
    // returns, purchase orders, cheques, fixed asset depreciation,
    // recurring transactions, manual/opening-balance corrections) - one
    // check here enforces the lock everywhere at once, same reasoning as
    // the balanced-debits-equal-credits check just above. A closed period
    // blocks ALL new postings dated inside it, full stop - the only way
    // through is to reopen the period first (already exists), post, then
    // re-close. Deliberately NOT special-cased for "today" - if an admin
    // closes the period covering today, today's sales are blocked too,
    // same as a real accounting close; the Fiscal Periods screen warns
    // about this before letting them confirm (see FiscalPeriodsTab), it's
    // not silently prevented here.
    const closedPeriod = await client.fiscalPeriod.findFirst({
      where: {
        tenantId,
        isClosed: true,
        startDate: { lte: effectiveDate },
        endDate: { gte: effectiveDate },
      },
    });
    if (closedPeriod) {
      const fmt = (d: Date) => d.toISOString().slice(0, 10);
      throw new BadRequestException(
        `This falls within the closed fiscal period "${closedPeriod.name}" (${fmt(closedPeriod.startDate)} to ${fmt(closedPeriod.endDate)}). Reopen the period first if this posting is required.`,
      );
    }

    const accounts = await client.chartOfAccount.findMany({
      where: { tenantId, code: { in: lines.map((l) => l.accountCode) } },
    });

    const accountsByCode = new Map(accounts.map((a) => [a.code, a]));

    for (const line of lines) {
      if (!accountsByCode.has(line.accountCode)) {
        throw new NotFoundException(
          `Chart of accounts code ${line.accountCode} not found for this tenant - has the chart of accounts been seeded?`,
        );
      }
    }

    return client.journalEntry.create({
      data: {
        tenantId,
        referenceType: referenceType as any,
        referenceId,
        description,
        createdBy,
        branchId,
        createdAt: effectiveDate,
        lines: {
          create: lines.map((line) => ({
            accountId: accountsByCode.get(line.accountCode)!.id,
            direction: line.direction,
            amount: line.amount,
          })),
        },
      },
      include: { lines: true },
    });
  }

  // Manual correcting entry for the accounting records - fixes a mistake in a *posted*
  // journal entry (wrong account, wrong amount) without ever editing or deleting it,
  // same append-only principle as everywhere else. Deliberately a simple two-line
  // debit/credit move rather than an arbitrary N-line builder - every other manual
  // correction call site in this codebase (depreciation, recurring transactions, credit
  // payments) is a single debit/credit pair too, and a real accountant's correction is
  // "move this amount from account A to account B," not a multi-account posting.
  //
  // referenceType 'MANUAL' already existed in the schema/enum (added when the Accounting
  // Engine was first built) but nothing had ever created an entry with it until now.
  // referenceId has no natural source record to point at here - a fresh id is minted so
  // the required column has a value without implying this correction is "about" some
  // other row.
  async createCorrectionEntry(
    tenantId: string,
    createdBy: string,
    data: {
      description: string;
      debitAccountCode: string;
      creditAccountCode: string;
      amount: number;
      // Period-locking build (Tier 2/3 #3): a correction is often dated to
      // when the original mistake actually happened, not when it was
      // caught - optional, defaults to now() exactly as before if omitted.
      entryDate?: string;
    },
  ) {
    if (!data.description?.trim()) {
      throw new BadRequestException('A description explaining the correction is required');
    }
    if (!data.amount || data.amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }
    if (data.debitAccountCode === data.creditAccountCode) {
      throw new BadRequestException('Debit and credit accounts must be different');
    }
    let parsedEntryDate: Date | undefined;
    if (data.entryDate) {
      parsedEntryDate = new Date(data.entryDate);
      if (Number.isNaN(parsedEntryDate.getTime())) {
        throw new BadRequestException('entryDate is not a valid date');
      }
    }

    const entry = await this.createJournalEntry(
      tenantId,
      'MANUAL',
      randomUUID(),
      `Correction: ${data.description.trim()}`,
      createdBy,
      [
        { accountCode: data.debitAccountCode, direction: 'DEBIT', amount: data.amount },
        { accountCode: data.creditAccountCode, direction: 'CREDIT', amount: data.amount },
      ],
      undefined,
      undefined,
      parsedEntryDate,
    );

    await this.auditLogService.log({
      tenantId,
      userId: createdBy,
      action: 'JOURNAL_CORRECTION',
      tableName: 'journal_entries',
      recordId: entry.id,
      newData: data,
    });

    return entry;
  }

  // ── Financial statements (UI-CRIT-02) ─────────────────────────────────
  //
  // COGS is computed directly from OrderItem.quantity * Product.costPrice
  // (each product's CURRENT weighted-average cost, not a cost-at-sale
  // snapshot), not from the ledger - orders.service.ts's createOrder only
  // ever posts Dr Cash/Bank/AR -> Cr Sales Revenue, deliberately never a
  // Dr COGS/Cr Inventory pair (inventory reduction is tracked via
  // BranchInventory.quantity + InventoryMovement, not a journal entry).
  // Changing that posting behavior would touch a core, heavily-tested
  // transaction path for comparatively little accuracy gain, so this stays
  // a computed reporting figure layered on top rather than a ledger-derived
  // one - same choice GET /orders/cogs already made.
  private async computeCogs(tenantId: string, from: Date, to: Date, branchId?: string) {
    const grouped = await this.prisma.orderItem.groupBy({
      by: ['productId'],
      where: {
        order: {
          tenantId,
          status: 'COMPLETED',
          ...(branchId && { branchId }),
          createdAt: { gte: from, lte: to },
        },
      },
      _sum: { quantity: true },
    });
    if (grouped.length === 0) return 0;

    const products = await this.prisma.product.findMany({
      where: { id: { in: grouped.map((g) => g.productId) } },
      select: { id: true, costPrice: true },
    });
    const costById = new Map(products.map((p) => [p.id, Number(p.costPrice)]));

    return grouped.reduce(
      (sum, g) => sum + (g._sum.quantity ?? 0) * (costById.get(g.productId) ?? 0),
      0,
    );
  }

  // Income Statement / P&L: Revenue - COGS - Operating Expenses = Net Profit.
  // fromDate/toDate default to the last 30 days, same convention as the
  // orders.service.ts analytics endpoints.
  // Section 3.1: branchId - see getJournalEntries's comment for how a
  // MANAGER ends up scoped here automatically. Income Statement (P&L) is
  // naturally attributable per branch, unlike Trial Balance/Balance
  // Sheet/Cash Flow below, which stay tenant-wide regardless of role.
  async getIncomeStatement(
    tenantId: string,
    fromDate?: string,
    toDate?: string,
    branchId?: string,
  ) {
    const { from, to } = resolveRange(fromDate, toDate);

    const accounts = await this.prisma.chartOfAccount.findMany({
      where: { tenantId, type: { in: ['REVENUE', 'EXPENSE'] } },
      orderBy: { code: 'asc' },
    });
    const totalsByAccount = await this.sumLinesByAccount(tenantId, {
      accountIds: accounts.map((a) => a.id),
      createdAtGte: from,
      createdAtLte: to,
      branchId,
    });

    const revenueLines: { code: string; name: string; amount: number }[] = [];
    const expenseLines: { code: string; name: string; amount: number }[] = [];
    let totalRevenue = 0;
    let totalExpenses = 0;

    for (const account of accounts) {
      const t = totalsByAccount.get(account.id) ?? { debit: 0, credit: 0 };
      if (account.type === 'REVENUE') {
        // Revenue accounts normally carry a credit balance.
        const amount = t.credit - t.debit;
        if (amount !== 0) {
          revenueLines.push({ code: account.code, name: account.name, amount });
          totalRevenue += amount;
        }
      } else {
        // Expense accounts normally carry a debit balance.
        const amount = t.debit - t.credit;
        if (amount !== 0) {
          expenseLines.push({ code: account.code, name: account.name, amount });
          totalExpenses += amount;
        }
      }
    }

    const cogs = await this.computeCogs(tenantId, from, to, branchId);
    const grossProfit = totalRevenue - cogs;
    const netProfit = grossProfit - totalExpenses;

    return {
      fromDate: from.toISOString(),
      toDate: to.toISOString(),
      revenue: { lines: revenueLines, total: totalRevenue },
      cogs,
      grossProfit,
      expenses: { lines: expenseLines, total: totalExpenses },
      netProfit,
    };
  }

  // Balance Sheet: Assets vs Liabilities + Equity, point-in-time (everything
  // posted up to and including asOfDate). Since this system never runs a
  // formal period-close (P&L accounts aren't zeroed into Equity at
  // year-end), a computed "Retained Earnings" line - cumulative net profit
  // from all recorded history up to asOfDate - is added to Equity so the
  // statement actually balances (Assets = Liabilities + Equity) instead of
  // silently omitting every dollar of profit/loss that's happened.
  async getBalanceSheet(tenantId: string, asOfDate?: string) {
    const asOf = asOfDate ? new Date(asOfDate) : new Date();

    const accounts = await this.prisma.chartOfAccount.findMany({
      where: { tenantId, type: { in: ['ASSET', 'LIABILITY', 'EQUITY'] } },
      orderBy: { code: 'asc' },
    });
    const totalsByAccount = await this.sumLinesByAccount(tenantId, {
      accountIds: accounts.map((a) => a.id),
      createdAtLte: asOf,
    });

    const assetLines: { code: string; name: string; amount: number }[] = [];
    const liabilityLines: { code: string; name: string; amount: number }[] = [];
    const equityLines: { code: string; name: string; amount: number }[] = [];
    let totalAssets = 0;
    let totalLiabilities = 0;
    let totalEquity = 0;

    // Cumulative net profit since inception (not just this "period" - a balance
    // sheet has no period, it's a snapshot, so this deliberately doesn't reuse
    // the date-range default getIncomeStatement uses).
    const inception = new Date(0);
    const cumulative = await this.computeCumulativeNetProfit(tenantId, inception, asOf);

    for (const account of accounts) {
      const t = totalsByAccount.get(account.id) ?? { debit: 0, credit: 0 };
      if (account.type === 'ASSET') {
        let amount = t.debit - t.credit;
        // Inventory(1030) is only ever debited by PO receipts - nothing posts a
        // Dr COGS/Cr Inventory pair when a sale happens (see getIncomeStatement's
        // comment on why not), so its raw ledger balance overstates on-hand
        // inventory by however much has been computed as sold. Net it down by
        // the same cumulative COGS the Retained Earnings line below already
        // assumes was expensed, or Assets would never equal Liabilities +
        // Equity once there'd been any sale at all.
        const isInventory = account.code === '1030';
        if (isInventory) amount -= cumulative.cogs;
        if (amount !== 0) {
          assetLines.push({
            code: account.code,
            name: isInventory ? `${account.name} (net of computed COGS)` : account.name,
            amount,
          });
          totalAssets += amount;
        }
      } else {
        const amount = t.credit - t.debit;
        if (amount !== 0) {
          const line = { code: account.code, name: account.name, amount };
          if (account.type === 'LIABILITY') {
            liabilityLines.push(line);
            totalLiabilities += amount;
          } else {
            equityLines.push(line);
            totalEquity += amount;
          }
        }
      }
    }

    if (cumulative.netProfit !== 0) {
      equityLines.push({ code: '3900', name: 'Retained Earnings (computed)', amount: cumulative.netProfit });
      totalEquity += cumulative.netProfit;
    }

    return {
      asOfDate: asOf.toISOString(),
      assets: { lines: assetLines, total: totalAssets },
      liabilities: { lines: liabilityLines, total: totalLiabilities },
      equity: { lines: equityLines, total: totalEquity },
      totalLiabilitiesAndEquity: totalLiabilities + totalEquity,
    };
  }

  private async computeCumulativeNetProfit(tenantId: string, from: Date, to: Date) {
    const accounts = await this.prisma.chartOfAccount.findMany({
      where: { tenantId, type: { in: ['REVENUE', 'EXPENSE'] } },
    });
    const totalsByAccount = await this.sumLinesByAccount(tenantId, {
      accountIds: accounts.map((a) => a.id),
      createdAtGte: from,
      createdAtLte: to,
    });
    let revenue = 0;
    let expenses = 0;
    for (const account of accounts) {
      const t = totalsByAccount.get(account.id) ?? { debit: 0, credit: 0 };
      if (account.type === 'REVENUE') revenue += t.credit - t.debit;
      else expenses += t.debit - t.credit;
    }
    const cogs = await this.computeCogs(tenantId, from, to);
    return { netProfit: revenue - cogs - expenses, cogs };
  }

  // Cash Flow Statement: net movement in Cash(1000)+Bank(1010) over the
  // range, bucketed into Operating/Investing/Financing by each journal
  // entry's referenceType. This is a categorization by transaction source,
  // not a formal indirect-method statement (this schema has no
  // operating/investing/financing tag on entries or accounts to derive one
  // from properly) - documented here rather than overclaiming GAAP rigor.
  // Financing is always $0 today: nothing in this system models a loan or
  // owner capital contribution/withdrawal as a journal entry yet.
  async getCashFlowStatement(tenantId: string, fromDate?: string, toDate?: string) {
    const { from, to } = resolveRange(fromDate, toDate);

    const cashAccounts = await this.prisma.chartOfAccount.findMany({
      where: { tenantId, code: { in: ['1000', '1010'] } },
    });
    const accountIds = cashAccounts.map((a) => a.id);

    const lines = await this.prisma.journalEntryLine.findMany({
      where: {
        accountId: { in: accountIds },
        journalEntry: { tenantId, createdAt: { gte: from, lte: to } },
      },
      select: {
        direction: true,
        amount: true,
        journalEntry: { select: { referenceType: true } },
      },
    });

    const byCategory = { operating: 0, investing: 0, financing: 0 };
    for (const line of lines) {
      const category = CASH_FLOW_CATEGORY[line.journalEntry.referenceType] ?? 'operating';
      // Cash/Bank are ASSET accounts: a debit increases the balance, a credit decreases it.
      const delta = line.direction === 'DEBIT' ? Number(line.amount) : -Number(line.amount);
      byCategory[category] += delta;
    }

    const netChange = byCategory.operating + byCategory.investing + byCategory.financing;

    const endingBalanceLines = await this.prisma.journalEntryLine.findMany({
      where: { accountId: { in: accountIds }, journalEntry: { tenantId, createdAt: { lte: to } } },
      select: { direction: true, amount: true },
    });
    const endingCash = endingBalanceLines.reduce(
      (sum, l) => sum + (l.direction === 'DEBIT' ? Number(l.amount) : -Number(l.amount)),
      0,
    );

    return {
      fromDate: from.toISOString(),
      toDate: to.toISOString(),
      operating: byCategory.operating,
      investing: byCategory.investing,
      financing: byCategory.financing,
      netChange,
      beginningCash: endingCash - netChange,
      endingCash,
    };
  }

  // Tax build (Tier 1): "tax collected over a period, by rate" - the one
  // basic report every business needs for filing, regardless of country
  // (this reads whatever rates/percentages the tenant configured
  // themselves in Tax Rates, nothing hardcoded to Zimbabwe or any other
  // jurisdiction's rules).
  //
  // Two figures, deliberately not merged into one number:
  //  - netTaxPayable: the ledger-accurate total - summed straight off the
  //    Tax Payable(2010) account's actual JournalEntryLine activity, so it
  //    automatically nets out sales, returns, AND voids correctly (void's
  //    reversal is a generic flip of whatever lines the original entry
  //    had - see orders.service.ts's voidOrder - so a voided taxed sale's
  //    Tax Payable credit is already reversed in this account's real
  //    balance). This is the one number that should tie out to the Trial
  //    Balance/Balance Sheet's own 2010 balance for this same range.
  //  - byRate: a breakdown of collected-minus-returned tax per rate, from
  //    OrderItem/ReturnItem directly (the only place a per-rate dimension
  //    exists - JournalEntryLine has no rate breakdown, only an account
  //    total). Both queries filter on status: 'COMPLETED', so a voided
  //    order's items are excluded automatically - live-verified (see
  //    scripts/test-tax-e2e.ts) that byRate and netTaxPayable agree exactly
  //    for a sale + return + void all happening within the same reported
  //    window, which covers the normal case (checking this week's/month's
  //    tax). The one real edge case: byRate filters on the order's CURRENT
  //    status, not its status as of the report's date range - so re-running
  //    a report for a PAST period, after an order from that period has
  //    since been voided, retroactively excludes it from byRate (voided
  //    "as of now") while netTaxPayable stays ledger-dated (the void's
  //    reversing entry, posted later, falls outside that past window and
  //    doesn't touch it). netTaxPayable is the one to trust as the actual
  //    ledger balance for a given range; byRate is for seeing which rate
  //    it came from.
  async getTaxReport(tenantId: string, fromDate?: string, toDate?: string, branchId?: string) {
    const { from, to } = resolveRange(fromDate, toDate);

    const taxPayableAccount = await this.prisma.chartOfAccount.findFirst({
      where: { tenantId, code: '2010' },
    });
    let netTaxPayable = 0;
    if (taxPayableAccount) {
      const totals = await this.sumLinesByAccount(tenantId, {
        accountIds: [taxPayableAccount.id],
        createdAtGte: from,
        createdAtLte: to,
        branchId,
      });
      const t = totals.get(taxPayableAccount.id) ?? { debit: 0, credit: 0 };
      netTaxPayable = t.credit - t.debit;
    }

    const rates = await this.prisma.taxRate.findMany({ where: { tenantId } });
    const rateById = new Map(rates.map((r) => [r.id, r]));

    const collectedRows = await this.prisma.orderItem.groupBy({
      by: ['taxRateId'],
      where: {
        taxRateId: { not: null },
        order: {
          tenantId,
          status: 'COMPLETED',
          createdAt: { gte: from, lte: to },
          ...(branchId && { branchId }),
        },
      },
      _sum: { taxAmount: true, subtotal: true },
    });

    const reversedRows = await this.prisma.returnItem.groupBy({
      by: ['taxRateId'],
      where: {
        taxRateId: { not: null },
        return: {
          tenantId,
          status: 'COMPLETED',
          createdAt: { gte: from, lte: to },
          ...(branchId && { branchId }),
        },
      },
      _sum: { taxAmount: true },
    });
    const reversedByRate = new Map(
      reversedRows.map((r) => [r.taxRateId as string, Number(r._sum.taxAmount ?? 0)]),
    );

    const byRate = collectedRows
      .filter((r) => r.taxRateId)
      .map((r) => {
        const rate = rateById.get(r.taxRateId as string);
        const collected = Number(r._sum.taxAmount ?? 0);
        const reversed = reversedByRate.get(r.taxRateId as string) ?? 0;
        return {
          taxRateId: r.taxRateId as string,
          taxRateName: rate?.name ?? 'Unknown rate',
          ratePct: rate ? Number(rate.rate) : 0,
          taxableSales: Number(r._sum.subtotal ?? 0),
          taxCollected: collected,
          taxReversedByReturns: reversed,
          netTax: roundToCents(collected - reversed),
        };
      })
      .sort((a, b) => b.netTax - a.netTax);

    return {
      fromDate: from.toISOString(),
      toDate: to.toISOString(),
      netTaxPayable,
      byRate,
    };
  }

  // Shared by all three statements: sums JournalEntryLine amounts per
  // account, split by direction, over an optional date window.
  private async sumLinesByAccount(
    tenantId: string,
    opts: {
      accountIds: string[];
      createdAtGte?: Date;
      createdAtLte?: Date;
      // Section 3.1: only ever passed by getIncomeStatement - Trial
      // Balance/Balance Sheet/Cash Flow's calls to this helper stay
      // tenant-wide, since those reflect the whole company's financial
      // position (shared bank account, etc.), not something that makes
      // sense to slice per branch.
      branchId?: string;
    },
  ) {
    const grouped = await this.prisma.journalEntryLine.groupBy({
      by: ['accountId', 'direction'],
      where: {
        accountId: { in: opts.accountIds },
        journalEntry: {
          tenantId,
          ...(opts.branchId && { branchId: opts.branchId }),
          ...(opts.createdAtGte || opts.createdAtLte
            ? {
                createdAt: {
                  ...(opts.createdAtGte && { gte: opts.createdAtGte }),
                  ...(opts.createdAtLte && { lte: opts.createdAtLte }),
                },
              }
            : {}),
        },
      },
      _sum: { amount: true },
    });

    const byAccount = new Map<string, { debit: number; credit: number }>();
    for (const row of grouped) {
      const entry = byAccount.get(row.accountId) ?? { debit: 0, credit: 0 };
      if (row.direction === 'DEBIT') entry.debit += Number(row._sum.amount ?? 0);
      else entry.credit += Number(row._sum.amount ?? 0);
      byAccount.set(row.accountId, entry);
    }
    return byAccount;
  }
}

// UI-CRIT-02 cash-flow categorization - see getCashFlowStatement's comment.
const CASH_FLOW_CATEGORY: Record<string, 'operating' | 'investing' | 'financing'> = {
  ORDER: 'operating',
  CREDIT_PAYMENT: 'operating',
  SUPPLIER_PAYMENT: 'operating',
  RETURN: 'operating',
  ORDER_VOID: 'operating',
  RECURRING_TRANSACTION: 'operating',
  PURCHASE_ORDER: 'operating',
  MANUAL: 'operating',
  STOCK_TRANSFER: 'operating',
  DEPRECIATION: 'investing',
};

// Same "default last 30 days" convention as orders.service.ts's
// resolveDateRange - kept as a separate local copy rather than exported
// cross-module to avoid coupling AccountingModule to OrdersModule for a
// three-line helper.
function resolveRange(fromDate?: string, toDate?: string): { from: Date; to: Date } {
  if (fromDate && toDate) {
    return { from: new Date(fromDate), to: new Date(toDate) };
  }
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 30);
  return { from, to };
}

// Tax build (Tier 1): same half-up cents rounding as orders.service.ts/
// returns.service.ts - avoids floating-point drift in the tax report's
// per-rate net figures.
function roundToCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}
