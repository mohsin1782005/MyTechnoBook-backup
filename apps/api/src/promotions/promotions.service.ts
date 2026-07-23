import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PromotionsService {
  constructor(private prisma: PrismaService) {}

  async createPromotion(
    tenantId: string,
    name: string,
    type: string,
    discountValue: number,
    startsAt: string,
    endsAt: string,
    productId?: string,
    minQuantity?: number,
  ) {
    if (new Date(startsAt) >= new Date(endsAt)) {
      throw new BadRequestException('startsAt must be before endsAt');
    }

    if (discountValue <= 0) {
      throw new BadRequestException('discountValue must be greater than zero');
    }

    if (productId) {
      const product = await this.prisma.product.findFirst({ where: { id: productId, tenantId } });
      if (!product) {
        throw new NotFoundException('Product not found');
      }
    }

    return this.prisma.promotion.create({
      data: {
        tenantId,
        name,
        type: type as any,
        productId,
        minQuantity,
        discountValue,
        startsAt: new Date(startsAt),
        endsAt: new Date(endsAt),
      },
    });
  }

  async getPromotions(tenantId: string, activeOnly?: boolean) {
    return this.prisma.promotion.findMany({
      where: {
        tenantId,
        ...(activeOnly && { isActive: true }),
      },
      include: { product: true },
      orderBy: { startsAt: 'desc' },
    });
  }

  async getPromotionById(tenantId: string, id: string) {
    const promotion = await this.prisma.promotion.findFirst({
      where: { id, tenantId },
      include: { product: true },
    });
    if (!promotion) {
      throw new NotFoundException('Promotion not found');
    }
    return promotion;
  }

  async deactivatePromotion(tenantId: string, id: string) {
    const promotion = await this.prisma.promotion.findFirst({ where: { id, tenantId } });
    if (!promotion) {
      throw new NotFoundException('Promotion not found');
    }

    return this.prisma.promotion.update({
      where: { id },
      data: { isActive: false },
    });
  }

  async calculateDiscount(tenantId: string, productId: string, quantity: number, unitPrice: number) {
    const now = new Date();
    const subtotal = quantity * unitPrice;

    const candidates = await this.prisma.promotion.findMany({
      where: {
        tenantId,
        isActive: true,
        startsAt: { lte: now },
        endsAt: { gte: now },
        OR: [{ productId }, { productId: null }],
      },
    });

    const applicable = candidates.filter((promo) => {
      const minQty = promo.minQuantity ?? 1;
      return quantity >= minQty;
    });

    const evaluated = applicable.map((promo) => {
      let discount = 0;
      const minQty = promo.minQuantity ?? 2;

      switch (promo.type) {
        case 'PERCENTAGE_DISCOUNT':
        case 'TIERED':
          discount = subtotal * (Number(promo.discountValue) / 100);
          break;
        case 'FIXED_DISCOUNT':
          discount = Math.min(Number(promo.discountValue), subtotal);
          break;
        case 'BOGO': {
          const freeUnits = Math.floor(quantity / Math.max(minQty, 2));
          discount = freeUnits * unitPrice;
          break;
        }
      }

      return {
        promotionId: promo.id,
        promotionName: promo.name,
        type: promo.type,
        discount: Math.round(discount * 100) / 100,
      };
    });

    const best = evaluated.reduce(
      (max, current) => (current.discount > (max?.discount ?? -1) ? current : max),
      null as (typeof evaluated)[number] | null,
    );

    return {
      subtotal,
      applicablePromotions: evaluated,
      bestDiscount: best?.discount ?? 0,
      appliedPromotion: best,
      finalTotal: subtotal - (best?.discount ?? 0),
    };
  }
}
