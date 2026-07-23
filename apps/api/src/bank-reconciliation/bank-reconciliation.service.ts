import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class BankReconciliationService {
  constructor(private prisma: PrismaService) {}

  async createEntry(
    tenantId: string,
    accountId: string,
    date: string,
    description: string,
    amount: number,
  ) {
    const account = await this.prisma.chartOfAccount.findFirst({ where: { id: accountId, tenantId } });
    if (!account) {
      throw new NotFoundException('Chart of account not found');
    }

    return this.prisma.bankStatementEntry.create({
      data: { tenantId, accountId, date: new Date(date), description, amount },
    });
  }

  async getEntries(tenantId: string, accountId?: string, isReconciled?: boolean) {
    return this.prisma.bankStatementEntry.findMany({
      where: {
        tenantId,
        ...(accountId && { accountId }),
        ...(isReconciled !== undefined && { isReconciled }),
      },
      include: { account: true },
      orderBy: { date: 'desc' },
    });
  }

  async getEntryById(tenantId: string, id: string) {
    return this.getEntryOrThrow(tenantId, id);
  }

  async matchEntry(tenantId: string, id: string, journalEntryId: string) {
    const entry = await this.getEntryOrThrow(tenantId, id);

    if (entry.isReconciled) {
      throw new BadRequestException('This bank statement entry is already reconciled');
    }

    const journalEntry = await this.prisma.journalEntry.findFirst({
      where: { id: journalEntryId, tenantId },
      include: { lines: true },
    });
    if (!journalEntry) {
      throw new NotFoundException('Journal entry not found');
    }

    const hasMatchingAccountLine = journalEntry.lines.some((line) => line.accountId === entry.accountId);
    if (!hasMatchingAccountLine) {
      throw new BadRequestException(
        'This journal entry has no line against the same account as the bank statement entry',
      );
    }

    return this.prisma.bankStatementEntry.update({
      where: { id },
      data: { isReconciled: true, matchedEntryId: journalEntryId },
    });
  }

  async unmatchEntry(tenantId: string, id: string) {
    const entry = await this.getEntryOrThrow(tenantId, id);

    if (!entry.isReconciled) {
      throw new BadRequestException('This bank statement entry is not reconciled');
    }

    return this.prisma.bankStatementEntry.update({
      where: { id },
      data: { isReconciled: false, matchedEntryId: null },
    });
  }

  private async getEntryOrThrow(tenantId: string, id: string) {
    const entry = await this.prisma.bankStatementEntry.findFirst({ where: { id, tenantId } });
    if (!entry) {
      throw new NotFoundException('Bank statement entry not found');
    }
    return entry;
  }
}
