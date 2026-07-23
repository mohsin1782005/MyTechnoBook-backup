import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class BudgetsService {
  constructor(private prisma: PrismaService) {}

  async createBudget(tenantId: string, accountId: string, periodName: string, amount: number) {
    const account = await this.prisma.chartOfAccount.findFirst({ where: { id: accountId, tenantId } });
    if (!account) {
      throw new NotFoundException('Chart of account not found');
    }

    if (amount <= 0) {
      throw new BadRequestException('amount must be greater than zero');
    }

    return this.prisma.budget.create({
      data: { tenantId, accountId, periodName, amount },
    });
  }

  async getBudgets(tenantId: string, accountId?: string, periodName?: string) {
    return this.prisma.budget.findMany({
      where: {
        tenantId,
        ...(accountId && { accountId }),
        ...(periodName && { periodName }),
      },
      include: { account: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getBudgetById(tenantId: string, id: string) {
    const budget = await this.prisma.budget.findFirst({
      where: { id, tenantId },
      include: { account: true },
    });
    if (!budget) {
      throw new NotFoundException('Budget not found');
    }
    return budget;
  }

  async deleteBudget(tenantId: string, id: string) {
    const budget = await this.prisma.budget.findFirst({ where: { id, tenantId } });
    if (!budget) {
      throw new NotFoundException('Budget not found');
    }

    await this.prisma.budget.delete({ where: { id } });
    return { success: true, message: 'Budget deleted' };
  }

  async getVariance(
    tenantId: string,
    accountId: string,
    periodName: string,
    fromDate: string,
    toDate: string,
  ) {
    const budget = await this.prisma.budget.findFirst({
      where: { tenantId, accountId, periodName },
      orderBy: { createdAt: 'desc' },
    });
    if (!budget) {
      throw new NotFoundException('No budget found for this account/periodName');
    }

    const lines = await this.prisma.journalEntryLine.findMany({
      where: {
        accountId,
        journalEntry: {
          tenantId,
          createdAt: { gte: new Date(fromDate), lte: new Date(toDate) },
        },
      },
    });

    const totalDebits = lines.filter((l) => l.direction === 'DEBIT').reduce((s, l) => s + Number(l.amount), 0);
    const totalCredits = lines.filter((l) => l.direction === 'CREDIT').reduce((s, l) => s + Number(l.amount), 0);
    const actual = totalDebits - totalCredits;
    const budgeted = Number(budget.amount);

    return {
      accountId,
      periodName,
      budgeted,
      actual,
      variance: actual - budgeted,
    };
  }
}
