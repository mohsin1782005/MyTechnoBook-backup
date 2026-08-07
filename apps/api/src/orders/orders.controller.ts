import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  Param,
  Request,
} from '@nestjs/common';
import { OrdersService } from './orders.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('orders')
export class OrdersController {
  constructor(private ordersService: OrdersService) {}

  @Post()
  @Roles('CASHIER', 'ADMIN', 'MANAGER')
  async createOrder(
    @Request() req: any,
    @Body()
    body: {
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

  // "Void/reversal authority" - deliberately not CASHIER. BranchScopeGuard still pins
  // a MANAGER to voiding only their own branch's orders via the owned-write-route table.
  @Post(':id/void')
  @Roles('ADMIN', 'MANAGER')
  async voidOrder(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { password: string; reason?: string },
  ) {
    return this.ordersService.voidOrder(
      req.user.tenantId,
      id,
      req.user.id,
      req.user.email,
      body.password,
      body.reason,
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
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.ordersService.getOrders(
      req.user.tenantId,
      branchId,
      fromDate,
      toDate,
      page ? Number(page) : undefined,
      pageSize ? Number(pageSize) : undefined,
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
    return this.ordersService.getSalesSummary(
      req.user.tenantId,
      branchId,
      fromDate,
      toDate,
    );
  }
}
