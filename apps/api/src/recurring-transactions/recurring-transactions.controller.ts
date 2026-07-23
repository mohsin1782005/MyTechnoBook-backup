import { Controller, Post, Get, Body, Param, Query, Request } from '@nestjs/common';
import { RecurringTransactionsService } from './recurring-transactions.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('recurring-transactions')
export class RecurringTransactionsController {
  constructor(private recurringTransactionsService: RecurringTransactionsService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createRecurringTransaction(
    @Request() req: any,
    @Body() body: {
      accountId: string;
      description: string;
      amount: number;
      frequency: string;
      nextRunDate: string;
    },
  ) {
    return this.recurringTransactionsService.createRecurringTransaction(
      req.user.tenantId,
      body.accountId,
      body.description,
      body.amount,
      body.frequency,
      body.nextRunDate,
    );
  }

  @Post('run-due')
  @Roles('ADMIN', 'MANAGER')
  async runDue(@Request() req: any) {
    return this.recurringTransactionsService.runDue(req.user.tenantId, req.user.id);
  }

  @Get()
  @Roles('ADMIN', 'MANAGER')
  async getRecurringTransactions(@Request() req: any, @Query('isActive') isActive?: string) {
    return this.recurringTransactionsService.getRecurringTransactions(
      req.user.tenantId,
      isActive !== undefined ? isActive === 'true' : undefined,
    );
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getById(@Request() req: any, @Param('id') id: string) {
    return this.recurringTransactionsService.getById(req.user.tenantId, id);
  }

  @Post(':id/deactivate')
  @Roles('ADMIN', 'MANAGER')
  async deactivate(@Request() req: any, @Param('id') id: string) {
    return this.recurringTransactionsService.deactivate(req.user.tenantId, id);
  }
}
