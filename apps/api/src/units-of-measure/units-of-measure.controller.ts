import { Controller, Post, Get, Delete, Body, Param, Query, Request } from '@nestjs/common';
import { UnitsOfMeasureService } from './units-of-measure.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('units-of-measure')
export class UnitsOfMeasureController {
  constructor(private unitsOfMeasureService: UnitsOfMeasureService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createUnit(
    @Request() req: any,
    @Body() body: {
      productId: string;
      name: string;
      conversionToBase: number;
      isBaseUnit?: boolean;
    },
  ) {
    return this.unitsOfMeasureService.createUnit(
      req.user.tenantId,
      body.productId,
      body.name,
      body.conversionToBase,
      body.isBaseUnit ?? false,
    );
  }

  @Get()
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getUnitsForProduct(@Request() req: any, @Query('productId') productId: string) {
    return this.unitsOfMeasureService.getUnitsForProduct(req.user.tenantId, productId);
  }

  @Delete(':id')
  @Roles('ADMIN', 'MANAGER')
  async deleteUnit(@Request() req: any, @Param('id') id: string) {
    return this.unitsOfMeasureService.deleteUnit(req.user.tenantId, id);
  }
}
