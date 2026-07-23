import { Controller, Post, Get, Body, Param, Request } from '@nestjs/common';
import { LoyaltyService } from './loyalty.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('loyalty')
export class LoyaltyController {
  constructor(private loyaltyService: LoyaltyService) {}

  @Post('accounts')
  @Roles('ADMIN', 'MANAGER')
  async createAccount(@Request() req: any, @Body() body: { customerId: string }) {
    return this.loyaltyService.createAccount(req.user.tenantId, body.customerId);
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
  async redeemPoints(
    @Request() req: any,
    @Param('customerId') customerId: string,
    @Body() body: { points: number; reason: string },
  ) {
    return this.loyaltyService.redeemPoints(req.user.tenantId, customerId, body.points, body.reason);
  }
}
