import { Controller, Post, Get, Delete, Body, Param, Query, Request } from '@nestjs/common';
import { GiftCardsService } from './gift-cards.service';
import { Roles } from '../common/decorators/roles.decorator';
import { RequiresFeature } from '../common/decorators/requires-feature.decorator';

@Controller('gift-cards')
export class GiftCardsController {
  constructor(private giftCardsService: GiftCardsService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  @RequiresFeature('giftCards')
  async issueGiftCard(
    @Request() req: any,
    @Body() body: { code: string; initialValue: number; customerId?: string; expiryDate?: string },
  ) {
    return this.giftCardsService.issueGiftCard(
      req.user.tenantId,
      body.code,
      body.initialValue,
      req.user.id,
      body.customerId,
      body.expiryDate,
    );
  }

  @Get()
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getGiftCards(
    @Request() req: any,
    @Query('status') status?: string,
    @Query('customerId') customerId?: string,
  ) {
    return this.giftCardsService.getGiftCards(req.user.tenantId, status, customerId);
  }

  @Get('code/:code')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getGiftCardByCode(@Request() req: any, @Param('code') code: string) {
    return this.giftCardsService.getGiftCardByCode(req.user.tenantId, code);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getGiftCardById(@Request() req: any, @Param('id') id: string) {
    return this.giftCardsService.getGiftCardById(req.user.tenantId, id);
  }

  @Get(':id/transactions')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getTransactions(@Request() req: any, @Param('id') id: string) {
    return this.giftCardsService.getTransactions(req.user.tenantId, id);
  }

  @Post(':id/redeem')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  @RequiresFeature('giftCards')
  async redeem(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { amount: number; orderId?: string },
  ) {
    return this.giftCardsService.redeem(req.user.tenantId, id, body.amount, req.user.id, body.orderId);
  }

  @Post(':id/cancel')
  @Roles('ADMIN', 'MANAGER')
  @RequiresFeature('giftCards')
  async cancelGiftCard(@Request() req: any, @Param('id') id: string) {
    return this.giftCardsService.cancelGiftCard(req.user.tenantId, id);
  }

  @Delete(':id')
  @Roles('ADMIN', 'MANAGER')
  @RequiresFeature('giftCards')
  async deleteGiftCard(@Request() req: any, @Param('id') id: string) {
    return this.giftCardsService.deleteGiftCard(req.user.tenantId, id);
  }
}
