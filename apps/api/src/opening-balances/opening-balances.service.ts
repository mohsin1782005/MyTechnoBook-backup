import { Injectable, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { CustomersService } from '../customers/customers.service';
import { SuppliersService } from '../suppliers/suppliers.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

const OPENING_BALANCE_EQUITY_CODE = '3100';
const ACCOUNTS_RECEIVABLE_CODE = '1020';
const ACCOUNTS_PAYABLE_CODE = '2000';

// Normal balance side per account type - same classification Balance
// Sheet/Income Statement already use (t.debit - t.credit for
// ASSET/EXPENSE, t.credit - t.debit for LIABILITY/EQUITY/REVENUE) - an
// opening balance is entered as a plain positive "what's the balance of
// this account" figure, and this decides which side of the entry it lands
// on, so a non-accountant business owner never has to think in debits and
// credits themselves.
const NORMAL_DEBIT_TYPES = new Set(['ASSET', 'EXPENSE']);

export interface OpeningBalanceLineInput {
  accountCode: string;
  amount: number;
}
export interface OpeningBalanceCustomerInput {
  customerId: string;
  amount: number;
}
export interface OpeningBalanceSupplierInput {
  supplierId: string;
  amount: number;
}

// Opening balances build (Tier 2 of the accounting audit's Tier 1 pair,
// built second per the client's own sequencing - tax handling first): "a
// business migrating from Gofrugal/NetTrade has real existing AR/AP/bank/
// inventory balances on day one, and there's no supported way to enter
// them" - this is that way. One balanced journal entry per call
// (referenceType OPENING_BALANCE), posted against Opening Balance
// Equity(3100) - the standard accounting term for exactly this purpose
// (same thing QuickBooks/Xero call it). Not a one-time-only action: the
// same endpoint handles the initial batch setup AND adding one more
// customer/account discovered later - each call is independently balanced
// and independently reviewable in the Journal Entries tab (referenceType
// filter already exists there).
@Injectable()
export class OpeningBalancesService {
  constructor(
    private prisma: PrismaService,
    private accountingService: AccountingService,
    private customersService: CustomersService,
    private suppliersService: SuppliersService,
    private auditLogService: AuditLogService,
  ) {}

  async recordOpeningBalances(
    tenantId: string,
    createdBy: string,
    data: {
      asOfDate?: string;
      lines?: OpeningBalanceLineInput[];
      customerBalances?: OpeningBalanceCustomerInput[];
      supplierBalances?: OpeningBalanceSupplierInput[];
    },
  ) {
    const lines = data.lines ?? [];
    const customerBalances = data.customerBalances ?? [];
    const supplierBalances = data.supplierBalances ?? [];

    if (lines.length === 0 && customerBalances.length === 0 && supplierBalances.length === 0) {
      throw new BadRequestException('Enter at least one account, customer, or supplier balance');
    }
    if (lines.some((l) => l.accountCode === ACCOUNTS_RECEIVABLE_CODE)) {
      throw new BadRequestException(
        'Accounts Receivable is set from the customer balances below, not as a direct account line - add it there instead',
      );
    }
    if (lines.some((l) => l.accountCode === ACCOUNTS_PAYABLE_CODE)) {
      throw new BadRequestException(
        'Accounts Payable is set from the supplier balances below, not as a direct account line - add it there instead',
      );
    }
    for (const l of [...lines]) {
      if (!(l.amount > 0)) {
        throw new BadRequestException(`${l.accountCode}: amount must be greater than zero`);
      }
    }
    for (const c of [...customerBalances, ...supplierBalances]) {
      if (!(c.amount > 0)) {
        throw new BadRequestException('Every customer/supplier balance must be greater than zero');
      }
    }

    const accountCodes = lines.map((l) => l.accountCode);
    const accounts = await this.prisma.chartOfAccount.findMany({
      where: { tenantId, code: { in: accountCodes } },
    });
    const typeByCode = new Map(accounts.map((a) => [a.code, a.type]));
    for (const code of accountCodes) {
      if (!typeByCode.has(code)) {
        throw new BadRequestException(
          `Chart of accounts code ${code} not found for this tenant - has the chart of accounts been seeded?`,
        );
      }
    }

    const journalLines: { accountCode: string; direction: 'DEBIT' | 'CREDIT'; amount: number }[] = [];
    for (const l of lines) {
      const type = typeByCode.get(l.accountCode)!;
      const direction = NORMAL_DEBIT_TYPES.has(type) ? ('DEBIT' as const) : ('CREDIT' as const);
      journalLines.push({ accountCode: l.accountCode, direction, amount: l.amount });
    }

    const customerTotal = customerBalances.reduce((sum, c) => sum + c.amount, 0);
    if (customerTotal > 0) {
      journalLines.push({ accountCode: ACCOUNTS_RECEIVABLE_CODE, direction: 'DEBIT', amount: customerTotal });
    }
    const supplierTotal = supplierBalances.reduce((sum, s) => sum + s.amount, 0);
    if (supplierTotal > 0) {
      journalLines.push({ accountCode: ACCOUNTS_PAYABLE_CODE, direction: 'CREDIT', amount: supplierTotal });
    }

    const totalDebits = journalLines.filter((l) => l.direction === 'DEBIT').reduce((s, l) => s + l.amount, 0);
    const totalCredits = journalLines.filter((l) => l.direction === 'CREDIT').reduce((s, l) => s + l.amount, 0);
    const diff = Math.round((totalDebits - totalCredits) * 100) / 100;
    // The plug: whichever side is short gets Opening Balance Equity added to
    // balance it. diff === 0 only happens if every line coincidentally
    // already balanced (rare but valid - e.g. entering both an asset and a
    // matching liability) - no zero-amount plug line gets posted then,
    // same "don't post a zero line" convention as the tax build's journal
    // splits.
    if (diff > 0) {
      journalLines.push({ accountCode: OPENING_BALANCE_EQUITY_CODE, direction: 'CREDIT', amount: diff });
    } else if (diff < 0) {
      journalLines.push({ accountCode: OPENING_BALANCE_EQUITY_CODE, direction: 'DEBIT', amount: -diff });
    }

    const description = `Opening balances${data.asOfDate ? ` as of ${data.asOfDate}` : ''}`;

    // Period-locking build (Tier 2/3 #3): asOfDate now actually backdates
    // this entry (previously decorative-only, see the schema/service
    // comments this build added) - parsed defensively, same as
    // customers.service.ts's recordOpeningBalance (an invalid string is
    // treated as "not given" rather than writing a garbage date).
    const parsedAsOfDate = data.asOfDate ? new Date(data.asOfDate) : undefined;
    const entryDate = parsedAsOfDate && !Number.isNaN(parsedAsOfDate.getTime()) ? parsedAsOfDate : undefined;

    return this.prisma.$transaction(async (tx) => {
      const entry = await this.accountingService.createJournalEntry(
        tenantId,
        'OPENING_BALANCE',
        randomUUID(),
        description,
        createdBy,
        journalLines,
        tx,
        undefined,
        entryDate,
      );

      for (const c of customerBalances) {
        await this.customersService.recordOpeningBalance(tenantId, c.customerId, c.amount, createdBy, tx, data.asOfDate);
      }
      for (const s of supplierBalances) {
        await this.suppliersService.recordOpeningBalance(tenantId, s.supplierId, s.amount, createdBy, tx, data.asOfDate);
      }

      return entry;
    }, TRANSACTION_OPTIONS).then(async (entry) => {
      // Audit-trail expansion (Tier 2/3 #2): a one-time-per-call but
      // high-impact posting (sets day-one balances across potentially many
      // accounts/customers/suppliers at once) - worth a trail same as
      // JOURNAL_CORRECTION.
      await this.auditLogService.log({
        tenantId,
        userId: createdBy,
        action: 'OPENING_BALANCE_RECORDED',
        tableName: 'journal_entries',
        recordId: entry.id,
        newData: {
          asOfDate: data.asOfDate ?? null,
          accountLines: lines.length,
          customerBalances: customerBalances.length,
          supplierBalances: supplierBalances.length,
        },
      });
      return entry;
    });
  }

  async getOpeningBalanceHistory(tenantId: string) {
    return this.accountingService.getJournalEntries(tenantId, 'OPENING_BALANCE');
  }

  // Tier 4 #4: the gap this closes - the Inventory(1030) line above is a
  // manually-typed lump sum with nothing checking it against the actual
  // imported product/stock data, and since CSV-imported products default to
  // costPrice 0 (see csv-import.worker.ts) there was previously no reliable
  // number to check it against even if something tried. Sums
  // quantity * costPrice across every branch for the tenant in one raw
  // query - Prisma's aggregate/groupBy can't multiply two columns together,
  // only sum a single field, so a raw query is the only way to compute this
  // in the database rather than pulling every BranchInventory row into Node
  // to multiply there (a real cost with ~9,924 products x branches). Tenant-
  // wide, not per-branch, matching how the Inventory line itself is entered
  // (Chart of Accounts stays tenant-wide by design - see JournalEntry's own
  // schema comment). This is advisory only - nothing here blocks or alters
  // what CommonBalancesService.recordOpeningBalances actually posts.
  async getComputedInventoryValue(tenantId: string) {
    const rows = await this.prisma.$queryRaw<
      Array<{ computedValue: string; productCount: bigint; totalQuantity: bigint }>
    >`
      SELECT
        COALESCE(SUM(bi.quantity * p."costPrice"), 0) AS "computedValue",
        COUNT(DISTINCT p.id) AS "productCount",
        COALESCE(SUM(bi.quantity), 0) AS "totalQuantity"
      FROM branch_inventory bi
      JOIN products p ON p.id = bi."productId"
      WHERE bi."tenantId" = ${tenantId} AND bi.quantity > 0
    `;

    const row = rows[0];
    return {
      computedValue: row ? Number(row.computedValue) : 0,
      productCount: row ? Number(row.productCount) : 0,
      totalQuantity: row ? Number(row.totalQuantity) : 0,
    };
  }
}
