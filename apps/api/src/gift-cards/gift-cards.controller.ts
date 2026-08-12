import {
  Controller,
  Post,
  Get,
  Delete,
  Body,
  Param,
  Query,
  Request,
} from '@nestjs/common';
import { GiftCardsService } from './gift-cards.service';
import { AuthService } from '../auth/auth.service';
import { Roles } from '../common/decorators/roles.decorator';
import { RequiresFeature } from '../common/decorators/requires-feature.decorator';

@Controller('gift-cards')
export class GiftCardsController {
  constructor(
    private giftCardsService: GiftCardsService,
    private authService: AuthService,
  ) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  @RequiresFeature('giftCards')
  async issueGiftCard(
    @Request() req: any,
    @Body()
    body: {
      code: string;
      initialValue: number;
      customerId?: string;
      expiryDate?: string;
    },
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
    return this.giftCardsService.getGiftCards(
      req.user.tenantId,
      status,
      customerId,
    );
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

  // Section 5.1: this endpoint isn't called internally by orders.service.ts
  // (POS gift-card usage only posts the accounting clearing-account entry,
  // it never actually decrements a specific card's balance - see that
  // file's own caveat comment) - it's the only path that ever redeems a
  // gift card, standalone or otherwise, so gating it here covers every case
  // with no risk of double-gating an already-approved internal call.
  //
  // CASHIER stays in @Roles - POS's own checkout flow is a legitimate
  // Cashier caller of this exact endpoint, gated by the step-up check below
  // (requireStepUpForCashier), not by role. The standalone Gift Cards
  // screen has no step-up form to satisfy that check, so a Cashier hitting
  // this from there was always going to dead-end on it regardless - the
  // fix for that is hiding the Redeem button on that screen for non-manager
  // roles (see GiftCardExpandedRow), not narrowing @Roles here, which would
  // also block POS's legitimate call.
  @Post(':id/redeem')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  @RequiresFeature('giftCards')
  async redeem(
    @Request() req: any,
    @Param('id') id: string,
    @Body()
    body: {
      amount: number;
      orderId?: string;
      managerStepUp?: { email?: string; password?: string };
    },
  ) {
    await this.authService.requireStepUpForCashier(
      req.user.role,
      req.user.tenantId,
      body.managerStepUp,
    );
    return this.giftCardsService.redeem(
      req.user.tenantId,
      id,
      body.amount,
      req.user.id,
      body.orderId,
    );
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
