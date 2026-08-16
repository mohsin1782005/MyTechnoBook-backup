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
      // UI-POS-1.4: a Cashier completing a credit sale, gift card
      // redemption, or loyalty point redemption at the till needs a
      // manager/admin to approve it - their credentials, re-verified
      // server-side the same way Order Void's step-up is.
      managerStepUp?: { email: string; password: string };
      // Multi-currency build (Tier 2/3 #4): omitted means paid in the
      // tenant's own base currency, exactly as before.
      tenderedCurrency?: string;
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
      req.user.role,
      body.managerStepUp,
      body.tenderedCurrency,
    );
  }

  // "Void/reversal authority" - deliberately not CASHIER. BranchScopeGuard still pins
  // a MANAGER to voiding only their own branch's orders via the owned-write-route table.
  // Section 5.2/5.3: body no longer carries the caller's own password - a
  // MANAGER now supplies adminStepUp (an Admin's credentials) instead of
  // re-verifying themselves; ADMIN needs neither.
  @Post(':id/void')
  @Roles('ADMIN', 'MANAGER')
  async voidOrder(
    @Request() req: any,
    @Param('id') id: string,
    @Body()
    body: {
      reason?: string;
      adminStepUp?: { email?: string; password?: string };
    },
  ) {
    return this.ordersService.voidOrder(
      req.user.tenantId,
      id,
      req.user.id,
      req.user.role,
      body.reason,
      body.adminStepUp,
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

  // UI-CRIT-01 (analytics dashboard): daily revenue for the trend line.
  // tzOffsetMinutes: JS's Date.getTimezoneOffset() value from the caller's
  // browser, so day boundaries land on the viewer's local calendar day
  // instead of UTC's. Optional/defaults to 0 (UTC) so a caller that omits
  // it (an older script, a direct API call) gets the same result as before
  // this param existed.
  @Get('revenue-trend')
  @Roles('ADMIN', 'MANAGER')
  async getRevenueTrend(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('tzOffsetMinutes') tzOffsetMinutes?: string,
  ) {
    return this.ordersService.getRevenueTrend(
      req.user.tenantId,
      branchId,
      fromDate,
      toDate,
      tzOffsetMinutes ? Number(tzOffsetMinutes) : undefined,
    );
  }

  // UI-CRIT-01: top N products by revenue, for the top-products bar chart.
  @Get('top-products')
  @Roles('ADMIN', 'MANAGER')
  async getTopProducts(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('limit') limit?: string,
  ) {
    return this.ordersService.getTopProducts(
      req.user.tenantId,
      branchId,
      fromDate,
      toDate,
      limit ? Number(limit) : undefined,
    );
  }

  // Milestone 5: staff/cashier performance - see orders.service.ts's
  // getSalesByCashier comment for why this is new rather than reused.
  @Get('by-cashier')
  @Roles('ADMIN', 'MANAGER')
  async getSalesByCashier(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.ordersService.getSalesByCashier(
      req.user.tenantId,
      branchId,
      fromDate,
      toDate,
    );
  }

  // UI-CRIT-01: revenue collapsed by hour-of-day (0-23) across the whole
  // range, for the hourly-sales heatmap (staffing decisions). tzOffsetMinutes:
  // see getRevenueTrend above - same param, same reasoning.
  @Get('hourly-sales')
  @Roles('ADMIN', 'MANAGER')
  async getHourlySales(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('tzOffsetMinutes') tzOffsetMinutes?: string,
  ) {
    return this.ordersService.getHourlySales(
      req.user.tenantId,
      branchId,
      fromDate,
      toDate,
      tzOffsetMinutes ? Number(tzOffsetMinutes) : undefined,
    );
  }

  // UI-CRIT-01: revenue by branch, for the ADMIN-only multi-branch
  // comparison chart. No branchId param - the whole point is every branch
  // at once. (BranchScopeGuard still pins a MANAGER/CASHIER's own branch in
  // if one of them ever calls this, per its generic no-branchId-in-query
  // rule - the frontend just never renders this chart for those roles.)
  @Get('by-branch')
  @Roles('ADMIN', 'MANAGER')
  async getRevenueByBranch(
    @Request() req: any,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.ordersService.getRevenueByBranch(
      req.user.tenantId,
      fromDate,
      toDate,
    );
  }

  // UI-CRIT-06: COGS/gross profit/margin for the selected range.
  @Get('cogs')
  @Roles('ADMIN', 'MANAGER')
  async getCogs(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.ordersService.getCogs(
      req.user.tenantId,
      branchId,
      fromDate,
      toDate,
    );
  }
}
