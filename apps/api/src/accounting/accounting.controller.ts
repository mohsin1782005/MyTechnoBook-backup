import { Controller, Post, Get, Body, Query, Request } from '@nestjs/common';
import { AccountingService } from './accounting.service';
import { Roles } from '../common/decorators/roles.decorator';
import { BlockedDuringTrial } from '../common/decorators/blocked-during-trial.decorator';

// Section 6.2: whole controller, reads included - matches the frontend's
// own TrialUpgradeGate (Section 6.1), which replaces the entire Accounting
// page for a trial tenant, not just its write actions.
@BlockedDuringTrial('Accounting')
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
    @Body()
    body: {
      description: string;
      debitAccountCode: string;
      creditAccountCode: string;
      amount: number;
      entryDate?: string;
    },
  ) {
    return this.accountingService.createCorrectionEntry(
      req.user.tenantId,
      req.user.id,
      body,
    );
  }

  @Get('chart-of-accounts')
  @Roles('ADMIN', 'MANAGER')
  async getChartOfAccounts(@Request() req: any) {
    return this.accountingService.getChartOfAccounts(req.user.tenantId);
  }

  // Section 3.1: branchId is auto-pinned to a MANAGER's own branch by
  // BranchScopeGuard whenever it's omitted from the query - same
  // mechanism every other branch-filterable GET in this app already
  // uses, so nothing MANAGER-specific needed here. ADMIN never gets
  // auto-pinned, so this stays tenant-wide for them, unchanged.
  @Get('journal-entries')
  @Roles('ADMIN', 'MANAGER')
  async getJournalEntries(
    @Request() req: any,
    @Query('referenceType') referenceType?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.accountingService.getJournalEntries(
      req.user.tenantId,
      referenceType,
      branchId,
    );
  }

  @Get('trial-balance')
  @Roles('ADMIN', 'MANAGER')
  async getTrialBalance(@Request() req: any) {
    return this.accountingService.getTrialBalance(req.user.tenantId);
  }

  // UI-CRIT-02: financial statements.
  // Section 3.1: branchId - same auto-pin-for-MANAGER mechanism as
  // getJournalEntries above. Trial Balance/Balance Sheet/Cash Flow below
  // deliberately don't take a branchId at all - they reflect the whole
  // company's financial position and stay tenant-wide for every role.
  @Get('income-statement')
  @Roles('ADMIN', 'MANAGER')
  async getIncomeStatement(
    @Request() req: any,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.accountingService.getIncomeStatement(
      req.user.tenantId,
      fromDate,
      toDate,
      branchId,
    );
  }

  @Get('balance-sheet')
  @Roles('ADMIN', 'MANAGER')
  async getBalanceSheet(
    @Request() req: any,
    @Query('asOfDate') asOfDate?: string,
  ) {
    return this.accountingService.getBalanceSheet(req.user.tenantId, asOfDate);
  }

  @Get('cash-flow')
  @Roles('ADMIN', 'MANAGER')
  async getCashFlowStatement(
    @Request() req: any,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.accountingService.getCashFlowStatement(
      req.user.tenantId,
      fromDate,
      toDate,
    );
  }

  // Tax build (Tier 1): "tax collected, by rate" - see
  // accounting.service.ts's getTaxReport for the netTaxPayable vs byRate
  // distinction. Section 3.1-style branchId auto-pin for MANAGER.
  @Get('tax-report')
  @Roles('ADMIN', 'MANAGER')
  async getTaxReport(
    @Request() req: any,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.accountingService.getTaxReport(
      req.user.tenantId,
      fromDate,
      toDate,
      branchId,
    );
  }
}
