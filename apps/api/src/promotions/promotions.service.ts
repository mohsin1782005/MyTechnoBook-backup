import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PromotionsService {
  constructor(private prisma: PrismaService) {}

  async createPromotion(
    tenantId: string,
    name: string,
    type: string,
    discountValue: number | undefined,
    startsAt: string,
    endsAt: string,
    productId?: string,
    minQuantity?: number,
  ) {
    if (new Date(startsAt) >= new Date(endsAt)) {
      throw new BadRequestException('startsAt must be before endsAt');
    }

    // BOGO is defined entirely by minQuantity/unitPrice - discountValue is not used to
    // compute its discount, so it's optional and not required to be positive.
    if (type !== 'BOGO' && (discountValue === undefined || discountValue <= 0)) {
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
        discountValue: discountValue ?? 0,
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

  async updatePromotion(
    tenantId: string,
    id: string,
    updates: {
      name?: string;
      type?: string;
      discountValue?: number;
      startsAt?: string;
      endsAt?: string;
      productId?: string | null;
      minQuantity?: number;
    },
  ) {
    const existing = await this.prisma.promotion.findFirst({ where: { id, tenantId } });
    if (!existing) {
      throw new NotFoundException('Promotion not found');
    }

    const merged = {
      name: updates.name ?? existing.name,
      type: updates.type ?? existing.type,
      discountValue: updates.discountValue ?? Number(existing.discountValue),
      startsAt: updates.startsAt ? new Date(updates.startsAt) : existing.startsAt,
      endsAt: updates.endsAt ? new Date(updates.endsAt) : existing.endsAt,
      productId: updates.productId !== undefined ? updates.productId : existing.productId,
      minQuantity: updates.minQuantity ?? existing.minQuantity,
    };

    if (merged.startsAt >= merged.endsAt) {
      throw new BadRequestException('startsAt must be before endsAt');
    }

    if (merged.type !== 'BOGO' && merged.discountValue <= 0) {
      throw new BadRequestException('discountValue must be greater than zero');
    }

    if (merged.productId) {
      const product = await this.prisma.product.findFirst({
        where: { id: merged.productId, tenantId },
      });
      if (!product) {
        throw new NotFoundException('Product not found');
      }
    }

    return this.prisma.promotion.update({
      where: { id },
      data: {
        name: merged.name,
        type: merged.type as any,
        discountValue: merged.discountValue,
        startsAt: merged.startsAt,
        endsAt: merged.endsAt,
        productId: merged.productId,
        minQuantity: merged.minQuantity,
      },
    });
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
          // minQuantity is "buy this many, get 1 free" (standard "Buy 2 Get 1 Free" = minQuantity: 2),
          // so a full cycle is minQuantity + 1 units, of which 1 is free.
          const groupSize = Math.max(minQty, 1) + 1;
          const freeUnits = Math.floor(quantity / groupSize);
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
