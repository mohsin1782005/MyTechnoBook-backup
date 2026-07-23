import { Controller, Post, Get, Delete, Body, Param, Query, Request } from '@nestjs/common';
import { ProductBatchesService } from './product-batches.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('product-batches')
export class ProductBatchesController {
  constructor(private productBatchesService: ProductBatchesService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createBatch(
    @Request() req: any,
    @Body() body: {
      productId: string;
      branchId: string;
      batchNumber: string;
      quantity: number;
      expiryDate?: string;
    },
  ) {
    return this.productBatchesService.createBatch(
      req.user.tenantId,
      body.productId,
      body.branchId,
      body.batchNumber,
      body.quantity,
      body.expiryDate,
    );
  }

  @Get('expiring-soon')
  @Roles('ADMIN', 'MANAGER')
  async getExpiringSoon(@Request() req: any, @Query('days') days?: string) {
    return this.productBatchesService.getExpiringSoon(req.user.tenantId, days ? Number(days) : 30);
  }

  @Get()
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getBatches(
    @Request() req: any,
    @Query('productId') productId?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.productBatchesService.getBatches(req.user.tenantId, productId, branchId);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getBatchById(@Request() req: any, @Param('id') id: string) {
    return this.productBatchesService.getBatchById(req.user.tenantId, id);
  }

  @Post(':id/adjust')
  @Roles('ADMIN', 'MANAGER')
  async adjustQuantity(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { delta: number },
  ) {
    return this.productBatchesService.adjustQuantity(req.user.tenantId, id, body.delta);
  }

  @Delete(':id')
  @Roles('ADMIN', 'MANAGER')
  async deleteBatch(@Request() req: any, @Param('id') id: string) {
    return this.productBatchesService.deleteBatch(req.user.tenantId, id);
  }
}
