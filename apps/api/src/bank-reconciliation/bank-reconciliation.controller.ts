import { Controller, Post, Get, Body, Param, Query, Request } from '@nestjs/common';
import { BankReconciliationService } from './bank-reconciliation.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('bank-statement-entries')
export class BankReconciliationController {
  constructor(private bankReconciliationService: BankReconciliationService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createEntry(
    @Request() req: any,
    @Body() body: { accountId: string; date: string; description: string; amount: number },
  ) {
    return this.bankReconciliationService.createEntry(
      req.user.tenantId,
      body.accountId,
      body.date,
      body.description,
      body.amount,
    );
  }

  @Get()
  @Roles('ADMIN', 'MANAGER')
  async getEntries(
    @Request() req: any,
    @Query('accountId') accountId?: string,
    @Query('isReconciled') isReconciled?: string,
  ) {
    return this.bankReconciliationService.getEntries(
      req.user.tenantId,
      accountId,
      isReconciled !== undefined ? isReconciled === 'true' : undefined,
    );
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getEntryById(@Request() req: any, @Param('id') id: string) {
    return this.bankReconciliationService.getEntryById(req.user.tenantId, id);
  }

  @Post(':id/match')
  @Roles('ADMIN', 'MANAGER')
  async matchEntry(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { journalEntryId: string },
  ) {
    return this.bankReconciliationService.matchEntry(req.user.tenantId, id, body.journalEntryId);
  }

  @Post(':id/unmatch')
  @Roles('ADMIN', 'MANAGER')
  async unmatchEntry(@Request() req: any, @Param('id') id: string) {
    return this.bankReconciliationService.unmatchEntry(req.user.tenantId, id);
  }
}
