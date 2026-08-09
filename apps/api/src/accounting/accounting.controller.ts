import { Controller, Post, Get, Body, Query, Request } from '@nestjs/common';
import { AccountingService } from './accounting.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('accounting')
export class AccountingController {
  constructor(private accountingService: AccountingService) {}

  @Post('chart-of-accounts/seed')
  @Roles('ADMIN')
  async seedChartOfAccounts(@Request() req: any) {
    return this.accountingService.seedChartOfAccounts(req.user.tenantId);
  }

  // ADMIN-only, unlike everything else on this controller (ADMIN + MANAGER) - a
  // correcting entry directly changes the accounting records, not just a customer's own
  // ledger, so it's held to the tighter bar the client asked for.
  @Post('journal-entries/correction')
  @Roles('ADMIN')
  async createCorrection(
    @Request() req: any,
    @Body() body: {
      description: string;
      debitAccountCode: string;
      creditAccountCode: string;
      amount: number;
    },
  ) {
    return this.accountingService.createCorrectionEntry(req.user.tenantId, req.user.id, body);
  }

  @Get('chart-of-accounts')
  @Roles('ADMIN', 'MANAGER')
  async getChartOfAccounts(@Request() req: any) {
    return this.accountingService.getChartOfAccounts(req.user.tenantId);
  }

  @Get('journal-entries')
  @Roles('ADMIN', 'MANAGER')
  async getJournalEntries(
    @Request() req: any,
    @Query('referenceType') referenceType?: string,
  ) {
    return this.accountingService.getJournalEntries(req.user.tenantId, referenceType);
  }

  @Get('trial-balance')
  @Roles('ADMIN', 'MANAGER')
  async getTrialBalance(@Request() req: any) {
    return this.accountingService.getTrialBalance(req.user.tenantId);
  }

  // UI-CRIT-02: financial statements.
  @Get('income-statement')
  @Roles('ADMIN', 'MANAGER')
  async getIncomeStatement(
    @Request() req: any,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.accountingService.getIncomeStatement(req.user.tenantId, fromDate, toDate);
  }

  @Get('balance-sheet')
  @Roles('ADMIN', 'MANAGER')
  async getBalanceSheet(@Request() req: any, @Query('asOfDate') asOfDate?: string) {
    return this.accountingService.getBalanceSheet(req.user.tenantId, asOfDate);
  }

  @Get('cash-flow')
  @Roles('ADMIN', 'MANAGER')
  async getCashFlowStatement(
    @Request() req: any,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.accountingService.getCashFlowStatement(req.user.tenantId, fromDate, toDate);
  }
}
