import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

const BANK_ACCOUNT_CODE = '1010';

function advanceDate(date: Date, frequency: string): Date {
  const next = new Date(date);
  if (frequency === 'WEEKLY') {
    next.setDate(next.getDate() + 7);
  } else if (frequency === 'MONTHLY') {
    next.setMonth(next.getMonth() + 1);
  } else if (frequency === 'YEARLY') {
    next.setFullYear(next.getFullYear() + 1);
  }
  return next;
}

@Injectable()
export class RecurringTransactionsService {
  constructor(
    private prisma: PrismaService,
    private accountingService: AccountingService,
  ) {}

  async createRecurringTransaction(
    tenantId: string,
    accountId: string,
    description: string,
    amount: number,
    frequency: string,
    nextRunDate: string,
  ) {
    const account = await this.prisma.chartOfAccount.findFirst({ where: { id: accountId, tenantId } });
    if (!account) {
      throw new NotFoundException('Chart of account not found');
    }

    if (amount <= 0) {
      throw new BadRequestException('amount must be greater than zero');
    }

    return this.prisma.recurringTransaction.create({
      data: {
        tenantId,
        accountId,
        description,
        amount,
        frequency: frequency as any,
        nextRunDate: new Date(nextRunDate),
      },
    });
  }

  async getRecurringTransactions(tenantId: string, isActive?: boolean) {
    return this.prisma.recurringTransaction.findMany({
      where: {
        tenantId,
        ...(isActive !== undefined && { isActive }),
      },
      include: { account: true },
      orderBy: { nextRunDate: 'asc' },
    });
  }

  async getById(tenantId: string, id: string) {
    const txn = await this.prisma.recurringTransaction.findFirst({
      where: { id, tenantId },
      include: { account: true },
    });
    if (!txn) {
      throw new NotFoundException('Recurring transaction not found');
    }
    return txn;
  }

  async deactivate(tenantId: string, id: string) {
    const txn = await this.prisma.recurringTransaction.findFirst({ where: { id, tenantId } });
    if (!txn) {
      throw new NotFoundException('Recurring transaction not found');
    }

    if (!txn.isActive) {
      throw new BadRequestException('This recurring transaction is already inactive');
    }

    return this.prisma.recurringTransaction.update({
      where: { id },
      data: { isActive: false },
    });
  }

  async runDue(tenantId: string, processedBy: string) {
    const now = new Date();
    const due = await this.prisma.recurringTransaction.findMany({
      where: { tenantId, isActive: true, nextRunDate: { lte: now } },
      include: { account: true },
    });

    const processed: { id: string; description: string; amount: number; newNextRunDate: Date }[] = [];

    for (const txn of due) {
      const amount = Number(txn.amount);

      await this.prisma.$transaction(async (tx) => {
        await this.accountingService.createJournalEntry(
          tenantId,
          'RECURRING_TRANSACTION',
          txn.id,
          `Recurring transaction: ${txn.description}`,
          processedBy,
          [
            { accountCode: txn.account.code, direction: 'DEBIT', amount },
            { accountCode: BANK_ACCOUNT_CODE, direction: 'CREDIT', amount },
          ],
          tx,
        );

        await tx.recurringTransaction.update({
          where: { id: txn.id },
          data: { nextRunDate: advanceDate(txn.nextRunDate, txn.frequency) },
        });
      }, TRANSACTION_OPTIONS);

      const updated = await this.prisma.recurringTransaction.findUnique({ where: { id: txn.id } });
      processed.push({
        id: txn.id,
        description: txn.description,
        amount,
        newNextRunDate: updated!.nextRunDate,
      });
    }

    return { processedCount: processed.length, processed };
  }
}
