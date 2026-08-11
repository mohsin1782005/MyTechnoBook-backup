import { Controller, Post, Get, Body, Param, Query, Request } from '@nestjs/common';
import { PurchaseOrdersService } from './purchase-orders.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(private purchaseOrdersService: PurchaseOrdersService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createPurchaseOrder(
    @Request() req: any,
    @Body() body: {
      branchId: string;
      supplierId: string;
      items: { productId: string; quantity: number; unitCost?: number }[];
    },
  ) {
    return this.purchaseOrdersService.createPurchaseOrder(
      req.user.tenantId,
      body.branchId,
      body.supplierId,
      req.user.id,
      body.items,
    );
  }

  @Get()
  @Roles('ADMIN', 'MANAGER')
  async getPurchaseOrders(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    return this.purchaseOrdersService.getPurchaseOrders(req.user.tenantId, branchId, status);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getPurchaseOrderById(@Request() req: any, @Param('id') id: string) {
    return this.purchaseOrdersService.getPurchaseOrderById(req.user.tenantId, id);
  }

  @Post(':id/send')
  @Roles('ADMIN', 'MANAGER')
  async sendPurchaseOrder(@Request() req: any, @Param('id') id: string) {
    return this.purchaseOrdersService.sendPurchaseOrder(req.user.tenantId, id);
  }

  @Post(':id/receive')
  @Roles('ADMIN', 'MANAGER')
  async receivePurchaseOrder(
    @Request() req: any,
    @Param('id') id: string,
    // Section 4.5: optional - only needed when some line was left without a
    // cost at creation time.
    @Body() body?: { costOverrides?: { itemId: string; unitCost: number }[] },
  ) {
    return this.purchaseOrdersService.receivePurchaseOrder(
      req.user.tenantId,
      id,
      req.user.id,
      body?.costOverrides,
    );
  }

  @Post(':id/cancel')
  @Roles('ADMIN', 'MANAGER')
  async cancelPurchaseOrder(@Request() req: any, @Param('id') id: string) {
    return this.purchaseOrdersService.cancelPurchaseOrder(req.user.tenantId, id);
  }
}
