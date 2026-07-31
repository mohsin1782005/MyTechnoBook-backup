import { Controller, Post, Get, Body, Param, Request } from '@nestjs/common';
import { LoyaltyService } from './loyalty.service';
import { Roles } from '../common/decorators/roles.decorator';
import { RequiresFeature } from '../common/decorators/requires-feature.decorator';

@Controller('loyalty')
export class LoyaltyController {
  constructor(private loyaltyService: LoyaltyService) {}

  @Post('accounts')
  @Roles('ADMIN', 'MANAGER')
  @RequiresFeature('loyalty')
  async createAccount(@Request() req: any, @Body() body: { customerId: string }) {
    return this.loyaltyService.createAccount(req.user.tenantId, body.customerId);
  }

  // Tenant-level earn/redeem rates in plain decimal form - the Owner Dashboard turns
  // these into "1 point per $X" / "Y points = $1" phrasing, and POS uses redeemRate to
  // show a live currency preview while a cashier is picking how many points to apply.
  @Get('rates')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getRates(@Request() req: any) {
    return this.loyaltyService.getRates(req.user.tenantId);
  }

  @Get('accounts/:customerId')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getAccount(@Request() req: any, @Param('customerId') customerId: string) {
    return this.loyaltyService.getAccount(req.user.tenantId, customerId);
  }

  @Get('accounts/:customerId/history')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getHistory(@Request() req: any, @Param('customerId') customerId: string) {
    return this.loyaltyService.getHistory(req.user.tenantId, customerId);
  }

  @Post('accounts/:customerId/earn')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  @RequiresFeature('loyalty')
  async earnPoints(
    @Request() req: any,
    @Param('customerId') customerId: string,
    @Body() body: { points: number; reason: string; orderId?: string },
  ) {
    return this.loyaltyService.earnPoints(
      req.user.tenantId,
      customerId,
      body.points,
      body.reason,
      body.orderId,
    );
  }

  @Post('accounts/:customerId/redeem')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  @RequiresFeature('loyalty')
  async redeemPoints(
    @Request() req: any,
    @Param('customerId') customerId: string,
    @Body() body: { points: number; reason: string },
  ) {
    // The service also returns valueRedeemed for order.service.ts's internal use; this
    // standalone endpoint keeps returning just the transaction, its existing shape.
    const { transaction } = await this.loyaltyService.redeemPoints(
      req.user.tenantId,
      customerId,
      body.points,
      body.reason,
    );
    return transaction;
  }
}
