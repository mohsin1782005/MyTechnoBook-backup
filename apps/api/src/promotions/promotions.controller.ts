import { Controller, Post, Patch, Get, Body, Param, Query, Request } from '@nestjs/common';
import { PromotionsService } from './promotions.service';
import { Roles } from '../common/decorators/roles.decorator';
import { RequiresFeature } from '../common/decorators/requires-feature.decorator';

@Controller('promotions')
export class PromotionsController {
  constructor(private promotionsService: PromotionsService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  @RequiresFeature('promotions')
  async createPromotion(
    @Request() req: any,
    @Body() body: {
      name: string;
      type: string;
      discountValue?: number;
      startsAt: string;
      endsAt: string;
      productId?: string;
      minQuantity?: number;
    },
  ) {
    return this.promotionsService.createPromotion(
      req.user.tenantId,
      body.name,
      body.type,
      body.discountValue,
      body.startsAt,
      body.endsAt,
      body.productId,
      body.minQuantity,
    );
  }

  @Post('calculate-discount')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  @RequiresFeature('promotions')
  async calculateDiscount(
    @Request() req: any,
    @Body() body: { productId: string; quantity: number; unitPrice: number },
  ) {
    return this.promotionsService.calculateDiscount(
      req.user.tenantId,
      body.productId,
      body.quantity,
      body.unitPrice,
    );
  }

  // ADMIN/MANAGER only - a cashier doesn't manage pricing rules, and calculate-discount
  // below (which they do need) doesn't expose the promotion list itself.
  @Get()
  @Roles('ADMIN', 'MANAGER')
  async getPromotions(@Request() req: any, @Query('activeOnly') activeOnly?: string) {
    return this.promotionsService.getPromotions(req.user.tenantId, activeOnly === 'true');
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getPromotionById(@Request() req: any, @Param('id') id: string) {
    return this.promotionsService.getPromotionById(req.user.tenantId, id);
  }

  @Patch(':id')
  @Roles('ADMIN', 'MANAGER')
  @RequiresFeature('promotions')
  async updatePromotion(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: {
      name?: string;
      type?: string;
      discountValue?: number;
      startsAt?: string;
      endsAt?: string;
      productId?: string | null;
      minQuantity?: number;
    },
  ) {
    return this.promotionsService.updatePromotion(req.user.tenantId, id, body);
  }

  @Post(':id/deactivate')
  @Roles('ADMIN', 'MANAGER')
  @RequiresFeature('promotions')
  async deactivatePromotion(@Request() req: any, @Param('id') id: string) {
    return this.promotionsService.deactivatePromotion(req.user.tenantId, id);
  }
}
