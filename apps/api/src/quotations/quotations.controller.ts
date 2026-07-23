import { Controller, Post, Get, Body, Param, Query, Request } from '@nestjs/common';
import { QuotationsService } from './quotations.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('quotations')
export class QuotationsController {
  constructor(private quotationsService: QuotationsService) {}

  @Post()
  @Roles('CASHIER', 'ADMIN', 'MANAGER')
  async createQuotation(
    @Request() req: any,
    @Body() body: {
      branchId: string;
      customerId?: string;
      items: { productId: string; quantity: number; unitPrice: number }[];
    },
  ) {
    return this.quotationsService.createQuotation(
      req.user.tenantId,
      body.branchId,
      req.user.id,
      body.customerId,
      body.items,
    );
  }

  @Get()
  @Roles('ADMIN', 'MANAGER')
  async getQuotations(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    return this.quotationsService.getQuotations(req.user.tenantId, branchId, status);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getQuotationById(
    @Request() req: any,
    @Param('id') id: string,
  ) {
    return this.quotationsService.getQuotationById(req.user.tenantId, id);
  }

  @Post(':id/convert')
  @Roles('CASHIER', 'ADMIN', 'MANAGER')
  async convertToOrder(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { tillId: string; paymentMethod: string },
  ) {
    return this.quotationsService.convertToOrder(
      req.user.tenantId,
      id,
      body.tillId,
      req.user.id,
      body.paymentMethod,
    );
  }
}
