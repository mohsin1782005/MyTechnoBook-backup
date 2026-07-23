import { Controller, Post, Get, Delete, Body, Param, Query, Request } from '@nestjs/common';
import { BudgetsService } from './budgets.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('budgets')
export class BudgetsController {
  constructor(private budgetsService: BudgetsService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createBudget(
    @Request() req: any,
    @Body() body: { accountId: string; periodName: string; amount: number },
  ) {
    return this.budgetsService.createBudget(req.user.tenantId, body.accountId, body.periodName, body.amount);
  }

  @Get('variance')
  @Roles('ADMIN', 'MANAGER')
  async getVariance(
    @Request() req: any,
    @Query('accountId') accountId: string,
    @Query('periodName') periodName: string,
    @Query('fromDate') fromDate: string,
    @Query('toDate') toDate: string,
  ) {
    return this.budgetsService.getVariance(req.user.tenantId, accountId, periodName, fromDate, toDate);
  }

  @Get()
  @Roles('ADMIN', 'MANAGER')
  async getBudgets(
    @Request() req: any,
    @Query('accountId') accountId?: string,
    @Query('periodName') periodName?: string,
  ) {
    return this.budgetsService.getBudgets(req.user.tenantId, accountId, periodName);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getBudgetById(@Request() req: any, @Param('id') id: string) {
    return this.budgetsService.getBudgetById(req.user.tenantId, id);
  }

  @Delete(':id')
  @Roles('ADMIN', 'MANAGER')
  async deleteBudget(@Request() req: any, @Param('id') id: string) {
    return this.budgetsService.deleteBudget(req.user.tenantId, id);
  }
}
