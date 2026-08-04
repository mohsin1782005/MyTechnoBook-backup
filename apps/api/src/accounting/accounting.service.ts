import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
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
];

type JournalLineInput = {
  accountCode: string;
  direction: 'DEBIT' | 'CREDIT';
  amount: number;
};

type PrismaTx = Prisma.TransactionClient;

@Injectable()
export class AccountingService {
  constructor(private prisma: PrismaService) {}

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

  async getJournalEntries(tenantId: string, referenceType?: string) {
    return this.prisma.journalEntry.findMany({
      where: {
        tenantId,
        ...(referenceType && { referenceType: referenceType as any }),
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
  ) {
    const client = tx ?? this.prisma;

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
    data: { description: string; debitAccountCode: string; creditAccountCode: string; amount: number },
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

    return this.createJournalEntry(
      tenantId,
      'MANUAL',
      randomUUID(),
      `Correction: ${data.description.trim()}`,
      createdBy,
      [
        { accountCode: data.debitAccountCode, direction: 'DEBIT', amount: data.amount },
        { accountCode: data.creditAccountCode, direction: 'CREDIT', amount: data.amount },
      ],
    );
  }
}
