import { Controller, Post, Get, Body, Query, Request } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('orders')
export class OrdersController {
  constructor(private ordersService: OrdersService) {}

  @Post()
  @Roles('CASHIER', 'ADMIN', 'MANAGER')
  async createOrder(
    @Request() req: any,
    @Body() body: {
      branchId: string;
      tillId: string;
      paymentMethod: string;
      items: { productId: string; quantity: number; unitPrice: number }[];
      customerId?: string;
      giftCardAmount?: number;
      loyaltyPointsRedeemed?: number;
      awardLoyaltyPoints?: boolean;
    },
  ) {
    return this.ordersService.createOrder(
      req.user.tenantId,
      body.branchId,
      body.tillId,
      req.user.id,
      body.paymentMethod,
      body.items,
      body.customerId,
      body.giftCardAmount,
      body.loyaltyPointsRedeemed,
      body.awardLoyaltyPoints,
    );
  }

  // CASHIER included because Order History is a cashier-facing screen (looking up a
  // recent sale at the counter). BranchScopeGuard pins MANAGER/CASHIER to their own
  // branch, so they only ever see their branch's orders.
  @Get()
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getOrders(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.ordersService.getOrders(
      req.user.tenantId,
      branchId,
      fromDate,
      toDate,
    );
  }

  @Get('today')
  @Roles('ADMIN', 'MANAGER')
  async getTodaySales(
    @Request() req: any,
    @Query('branchId') branchId?: string,
  ) {
    return this.ordersService.getTodaySales(req.user.tenantId, branchId);
  }

  @Get('summary')
  @Roles('ADMIN', 'MANAGER')
  async getSalesSummary(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.ordersService.getSalesSummary(req.user.tenantId, branchId, fromDate, toDate);
  }
}