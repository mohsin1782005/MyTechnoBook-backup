import { Controller, Post, Get, Body, Param, Request } from '@nestjs/common';
import { FiscalPeriodsService } from './fiscal-periods.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('fiscal-periods')
export class FiscalPeriodsController {
  constructor(private fiscalPeriodsService: FiscalPeriodsService) {}

  @Post()
  @Roles('ADMIN')
  async createPeriod(
    @Request() req: any,
    @Body() body: { name: string; startDate: string; endDate: string },
  ) {
    return this.fiscalPeriodsService.createPeriod(req.user.tenantId, body.name, body.startDate, body.endDate);
  }

  @Get()
  @Roles('ADMIN', 'MANAGER')
  async getPeriods(@Request() req: any) {
    return this.fiscalPeriodsService.getPeriods(req.user.tenantId);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getPeriodById(@Request() req: any, @Param('id') id: string) {
    return this.fiscalPeriodsService.getPeriodById(req.user.tenantId, id);
  }

  @Post(':id/close')
  @Roles('ADMIN')
  async closePeriod(@Request() req: any, @Param('id') id: string) {
    return this.fiscalPeriodsService.closePeriod(req.user.tenantId, id, req.user.id);
  }

  @Post(':id/reopen')
  @Roles('ADMIN')
  async reopenPeriod(@Request() req: any, @Param('id') id: string) {
    return this.fiscalPeriodsService.reopenPeriod(req.user.tenantId, id);
  }
}
