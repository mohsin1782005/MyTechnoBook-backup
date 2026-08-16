import { Body, Controller, Get, Post, Request } from '@nestjs/common';
import {
  OpeningBalancesService,
  type OpeningBalanceLineInput,
  type OpeningBalanceCustomerInput,
  type OpeningBalanceSupplierInput,
} from './opening-balances.service';
import { Roles } from '../common/decorators/roles.decorator';

// ADMIN only - same tighter bar as the Journal Entry correction endpoint,
// since this posts directly to the accounting records (not one customer's
// ledger in isolation).
@Controller('opening-balances')
@Roles('ADMIN')
export class OpeningBalancesController {
  constructor(private openingBalancesService: OpeningBalancesService) {}

  @Post()
  async recordOpeningBalances(
    @Request() req: any,
    @Body()
    body: {
      asOfDate?: string;
      lines?: OpeningBalanceLineInput[];
      customerBalances?: OpeningBalanceCustomerInput[];
      supplierBalances?: OpeningBalanceSupplierInput[];
    },
  ) {
    return this.openingBalancesService.recordOpeningBalances(req.user.tenantId, req.user.id, body);
  }

  @Get()
  async getOpeningBalanceHistory(@Request() req: any) {
    return this.openingBalancesService.getOpeningBalanceHistory(req.user.tenantId);
  }

  // Tier 4 #4: read-only, advisory - see the service method's own comment.
  @Get('computed-inventory-value')
  async getComputedInventoryValue(@Request() req: any) {
    return this.openingBalancesService.getComputedInventoryValue(req.user.tenantId);
  }
}
