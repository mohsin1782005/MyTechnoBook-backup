import { Controller, Post, Get, Body, Param, Query, Request } from '@nestjs/common';
import { ProductSerialsService } from './product-serials.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('product-serials')
export class ProductSerialsController {
  constructor(private productSerialsService: ProductSerialsService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async registerSerial(
    @Request() req: any,
    @Body() body: { productId: string; branchId: string; serialNumber: string },
  ) {
    return this.productSerialsService.registerSerial(
      req.user.tenantId,
      body.productId,
      body.branchId,
      body.serialNumber,
    );
  }

  @Get()
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getSerials(
    @Request() req: any,
    @Query('productId') productId?: string,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    return this.productSerialsService.getSerials(req.user.tenantId, productId, branchId, status);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getSerialById(@Request() req: any, @Param('id') id: string) {
    return this.productSerialsService.getSerialById(req.user.tenantId, id);
  }

  @Post(':id/sell')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async sellSerial(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { orderId: string },
  ) {
    return this.productSerialsService.sellSerial(req.user.tenantId, id, body.orderId);
  }

  @Post(':id/return')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async returnSerial(@Request() req: any, @Param('id') id: string) {
    return this.productSerialsService.returnSerial(req.user.tenantId, id);
  }

  @Post(':id/restock')
  @Roles('ADMIN', 'MANAGER')
  async restockSerial(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { branchId?: string },
  ) {
    return this.productSerialsService.restockSerial(req.user.tenantId, id, body?.branchId);
  }

  @Post(':id/transfer')
  @Roles('ADMIN', 'MANAGER')
  async transferSerial(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { toBranchId: string },
  ) {
    return this.productSerialsService.transferSerial(req.user.tenantId, id, body.toBranchId);
  }
}
