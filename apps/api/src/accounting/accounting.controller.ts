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
}
