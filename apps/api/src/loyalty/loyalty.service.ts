import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

type PrismaTx = Prisma.TransactionClient;

// 1 point earned per $10 of order total, rounded down.
const POINTS_PER_CURRENCY_UNIT = 0.1;

@Injectable()
export class LoyaltyService {
  constructor(private prisma: PrismaService) {}

  async createAccount(tenantId: string, customerId: string) {
    const customer = await this.prisma.customer.findFirst({ where: { id: customerId, tenantId } });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const existing = await this.prisma.loyaltyAccount.findUnique({ where: { customerId } });
    if (existing) {
      throw new BadRequestException('This customer already has a loyalty account');
    }

    return this.prisma.loyaltyAccount.create({
      data: { tenantId, customerId, pointsBalance: 0 },
    });
  }

  async getAccount(tenantId: string, customerId: string) {
    const account = await this.prisma.loyaltyAccount.findFirst({
      where: { tenantId, customerId },
    });
    if (!account) {
      throw new NotFoundException('Loyalty account not found');
    }
    return account;
  }

  async getHistory(tenantId: string, customerId: string) {
    const account = await this.getAccount(tenantId, customerId);
    return this.prisma.loyaltyTransaction.findMany({
      where: { tenantId, loyaltyAccountId: account.id },
      orderBy: { createdAt: 'desc' },
    });
  }

  async earnPoints(
    tenantId: string,
    customerId: string,
    points: number,
    reason: string,
    orderId?: string,
    tx?: PrismaTx,
  ) {
    if (points <= 0) {
      throw new BadRequestException('Points must be greater than zero');
    }

    if (tx) {
      return this.writeEarn(tx, tenantId, customerId, points, reason, orderId);
    }
    return this.prisma.$transaction((innerTx) =>
      this.writeEarn(innerTx, tenantId, customerId, points, reason, orderId),
    );
  }

  private async writeEarn(
    tx: PrismaTx,
    tenantId: string,
    customerId: string,
    points: number,
    reason: string,
    orderId: string | undefined,
  ) {
    let account = await tx.loyaltyAccount.findUnique({ where: { customerId } });
    if (!account) {
      account = await tx.loyaltyAccount.create({
        data: { tenantId, customerId, pointsBalance: 0 },
      });
    }

    await tx.loyaltyAccount.update({
      where: { id: account.id },
      data: { pointsBalance: { increment: points } },
    });

    return tx.loyaltyTransaction.create({
      data: {
        tenantId,
        loyaltyAccountId: account.id,
        orderId,
        points,
        reason,
      },
    });
  }

  async redeemPoints(tenantId: string, customerId: string, points: number, reason: string) {
    if (points <= 0) {
      throw new BadRequestException('Points must be greater than zero');
    }

    return this.prisma.$transaction(async (tx) => {
      const account = await tx.loyaltyAccount.findFirst({ where: { tenantId, customerId } });
      if (!account) {
        throw new NotFoundException('Loyalty account not found');
      }

      if (account.pointsBalance < points) {
        throw new BadRequestException(
          `Insufficient points balance: has ${account.pointsBalance}, tried to redeem ${points}`,
        );
      }

      await tx.loyaltyAccount.update({
        where: { id: account.id },
        data: { pointsBalance: { decrement: points } },
      });

      return tx.loyaltyTransaction.create({
        data: {
          tenantId,
          loyaltyAccountId: account.id,
          points: -points,
          reason,
        },
      });
    });
  }

  static pointsForOrderTotal(totalAmount: number): number {
    return Math.floor(totalAmount * POINTS_PER_CURRENCY_UNIT);
  }
}
