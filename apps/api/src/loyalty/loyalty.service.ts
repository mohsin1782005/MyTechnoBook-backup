import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

type PrismaTx = Prisma.TransactionClient;

// Fallback only - schema.prisma defaults every tenant to these on creation, so this
// path is defensive (e.g. a tenant row somehow missing the column default).
const DEFAULT_EARN_RATE = 0.1;
const DEFAULT_REDEEM_RATE = 0.01;

@Injectable()
export class LoyaltyService {
  constructor(private prisma: PrismaService) {}

  async getRates(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { loyaltyEarnRate: true, loyaltyRedeemRate: true },
    });
    return {
      earnRate: Number(tenant?.loyaltyEarnRate ?? DEFAULT_EARN_RATE),
      redeemRate: Number(tenant?.loyaltyRedeemRate ?? DEFAULT_REDEEM_RATE),
    };
  }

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

  async redeemPoints(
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
      return this.writeRedeem(tx, tenantId, customerId, points, reason, orderId);
    }
    return this.prisma.$transaction((innerTx) =>
      this.writeRedeem(innerTx, tenantId, customerId, points, reason, orderId),
    );
  }

  /**
   * Returns valueRedeemed alongside the transaction so a caller (order creation) can
   * post the correct accounting split without trusting a client-supplied currency
   * amount - only the point count is trusted, the value is always computed here from
   * the tenant's own stored rate.
   */
  private async writeRedeem(
    tx: PrismaTx,
    tenantId: string,
    customerId: string,
    points: number,
    reason: string,
    orderId: string | undefined,
  ) {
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

    const transaction = await tx.loyaltyTransaction.create({
      data: {
        tenantId,
        loyaltyAccountId: account.id,
        orderId,
        points: -points,
        reason,
      },
    });

    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: { loyaltyRedeemRate: true },
    });
    const valueRedeemed = points * Number(tenant?.loyaltyRedeemRate ?? DEFAULT_REDEEM_RATE);

    return { transaction, valueRedeemed };
  }

  /** Points earned = floor(orderTotal * tenant's loyaltyEarnRate). Reads the rate
   *  inside the same transaction as order creation so it's never stale mid-write. */
  async calculateEarnedPoints(tenantId: string, totalAmount: number, tx?: PrismaTx) {
    const client = tx ?? this.prisma;
    const tenant = await client.tenant.findUnique({
      where: { id: tenantId },
      select: { loyaltyEarnRate: true },
    });
    const rate = Number(tenant?.loyaltyEarnRate ?? DEFAULT_EARN_RATE);
    return Math.floor(totalAmount * rate);
  }
}
