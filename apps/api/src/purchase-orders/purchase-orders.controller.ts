import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Query,
  Request,
} from '@nestjs/common';
import { PurchaseOrdersService } from './purchase-orders.service';
import { AuthService } from '../auth/auth.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(
    private purchaseOrdersService: PurchaseOrdersService,
    private authService: AuthService,
  ) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createPurchaseOrder(
    @Request() req: any,
    @Body()
    body: {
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
    return this.purchaseOrdersService.getPurchaseOrders(
      req.user.tenantId,
      branchId,
      status,
    );
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getPurchaseOrderById(@Request() req: any, @Param('id') id: string) {
    return this.purchaseOrdersService.getPurchaseOrderById(
      req.user.tenantId,
      id,
    );
  }

  @Post(':id/send')
  @Roles('ADMIN', 'MANAGER')
  async sendPurchaseOrder(@Request() req: any, @Param('id') id: string) {
    return this.purchaseOrdersService.sendPurchaseOrder(req.user.tenantId, id);
  }

  // Section 5.2: creates a real Accounts Payable liability and increases
  // inventory on one Manager's word alone (nobody else confirms the goods
  // actually arrived as claimed) - now needs Admin approval too.
  @Post(':id/receive')
  @Roles('ADMIN', 'MANAGER')
  async receivePurchaseOrder(
    @Request() req: any,
    @Param('id') id: string,
    // Section 4.5: costOverrides optional - only needed when some line was
    // left without a cost at creation time. Section 5.2: adminStepUp
    // optional - only needed when the caller is a MANAGER.
    @Body()
    body?: {
      costOverrides?: { itemId: string; unitCost: number }[];
      adminStepUp?: { email?: string; password?: string };
    },
  ) {
    await this.authService.requireStepUpForManager(
      req.user.role,
      req.user.tenantId,
      body?.adminStepUp,
    );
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
    return this.purchaseOrdersService.cancelPurchaseOrder(
      req.user.tenantId,
      id,
      req.user.id,
    );
  }
}
