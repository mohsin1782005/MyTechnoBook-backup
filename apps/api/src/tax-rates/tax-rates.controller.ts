import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Request } from '@nestjs/common';
import { TaxRatesService } from './tax-rates.service';
import { Roles } from '../common/decorators/roles.decorator';

// ADMIN/MANAGER manage rates (same bar as Promotions - a pricing/tax-policy
// setup task, not a cashier one); GET is open to CASHIER too since POS
// needs to read active rates to compute a live checkout preview (the
// authoritative calculation still happens server-side in createOrder,
// never trusted from the frontend - see orders.service.ts).
@Controller('tax-rates')
export class TaxRatesController {
  constructor(private taxRatesService: TaxRatesService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createTaxRate(@Request() req: any, @Body() body: { name: string; rate: number }) {
    return this.taxRatesService.createTaxRate(req.user.tenantId, body.name, body.rate);
  }

  @Get()
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getTaxRates(@Request() req: any, @Query('activeOnly') activeOnly?: string) {
    return this.taxRatesService.getTaxRates(req.user.tenantId, activeOnly === 'true');
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getTaxRateById(@Request() req: any, @Param('id') id: string) {
    return this.taxRatesService.getTaxRateById(req.user.tenantId, id);
  }

  @Patch(':id')
  @Roles('ADMIN', 'MANAGER')
  async updateTaxRate(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { name?: string; rate?: number; isActive?: boolean },
  ) {
    return this.taxRatesService.updateTaxRate(req.user.tenantId, id, body);
  }

  // Real hard-delete, but only when the rate has never been used - see
  // tax-rates.service.ts's deleteTaxRate. Same ADMIN/MANAGER bar as the
  // rest of this controller.
  @Delete(':id')
  @Roles('ADMIN', 'MANAGER')
  async deleteTaxRate(@Request() req: any, @Param('id') id: string) {
    return this.taxRatesService.deleteTaxRate(req.user.tenantId, id, req.user.id);
  }
}
