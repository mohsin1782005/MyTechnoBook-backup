import { Body, Controller, Get, Param, Patch, Post, Query, Request } from '@nestjs/common';
import { CurrencyRatesService } from './currency-rates.service';
import { Roles } from '../common/decorators/roles.decorator';

// ADMIN/MANAGER manage rates (same bar as Tax Rates/Promotions - a
// pricing-policy setup task, not a cashier one); GET is open to CASHIER
// too since POS needs to read active rates to offer them at checkout.
@Controller('currency-rates')
export class CurrencyRatesController {
  constructor(private currencyRatesService: CurrencyRatesService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async setRate(@Request() req: any, @Body() body: { currencyCode: string; rateToBase: number }) {
    return this.currencyRatesService.setRate(req.user.tenantId, body.currencyCode, body.rateToBase);
  }

  @Get()
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getRates(@Request() req: any, @Query('activeOnly') activeOnly?: string) {
    return this.currencyRatesService.getRates(req.user.tenantId, activeOnly === 'true');
  }

  @Patch(':id')
  @Roles('ADMIN', 'MANAGER')
  async setActive(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { isActive: boolean },
  ) {
    return this.currencyRatesService.setActive(req.user.tenantId, id, body.isActive);
  }
}
