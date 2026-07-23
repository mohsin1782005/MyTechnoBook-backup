import { Injectable, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

@Injectable()
export class GiftCardsService {
  constructor(private prisma: PrismaService) {}

  async issueGiftCard(
    tenantId: string,
    code: string,
    initialValue: number,
    issuedBy: string,
    customerId?: string,
    expiryDate?: string,
  ) {
    if (initialValue <= 0) {
      throw new BadRequestException('initialValue must be greater than zero');
    }

    const existing = await this.prisma.giftCard.findUnique({
      where: { tenantId_code: { tenantId, code } },
    });
    if (existing) {
      throw new ConflictException('A gift card with this code already exists for this tenant');
    }

    return this.prisma.giftCard.create({
      data: {
        tenantId,
        code,
        customerId,
        initialValue,
        currentBalance: initialValue,
        status: 'ACTIVE',
        issuedBy,
        expiryDate: expiryDate ? new Date(expiryDate) : undefined,
      },
    });
  }

  async getGiftCards(tenantId: string, status?: string, customerId?: string) {
    return this.prisma.giftCard.findMany({
      where: {
        tenantId,
        ...(status && { status: status as any }),
        ...(customerId && { customerId }),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getGiftCardById(tenantId: string, id: string) {
    return this.getCardOrThrow(tenantId, id);
  }

  async getGiftCardByCode(tenantId: string, code: string) {
    const card = await this.prisma.giftCard.findUnique({ where: { tenantId_code: { tenantId, code } } });
    if (!card) {
      throw new NotFoundException('Gift card not found');
    }
    return card;
  }

  async getTransactions(tenantId: string, id: string) {
    await this.getCardOrThrow(tenantId, id);
    return this.prisma.giftCardTransaction.findMany({
      where: { tenantId, giftCardId: id },
      orderBy: { createdAt: 'desc' },
    });
  }

  async redeem(tenantId: string, id: string, amount: number, createdBy: string, orderId?: string) {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }

    const card = await this.getCardOrThrow(tenantId, id);

    if (card.status !== 'ACTIVE') {
      throw new BadRequestException(`Gift card is ${card.status.toLowerCase()}, cannot redeem`);
    }

    if (card.expiryDate && card.expiryDate < new Date()) {
      throw new BadRequestException('Gift card has expired');
    }

    const currentBalance = Number(card.currentBalance);
    if (amount > currentBalance) {
      throw new BadRequestException(
        `Insufficient gift card balance: has ${currentBalance}, tried to redeem ${amount}`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const balanceAfter = currentBalance - amount;

      const transaction = await tx.giftCardTransaction.create({
        data: {
          tenantId,
          giftCardId: id,
          orderId,
          amount,
          balanceAfter,
          createdBy,
        },
      });

      await tx.giftCard.update({
        where: { id },
        data: {
          currentBalance: balanceAfter,
          ...(balanceAfter === 0 && { status: 'REDEEMED' }),
        },
      });

      return transaction;
    }, TRANSACTION_OPTIONS);
  }

  async cancelGiftCard(tenantId: string, id: string) {
    const card = await this.getCardOrThrow(tenantId, id);

    if (card.status !== 'ACTIVE') {
      throw new BadRequestException(`Gift card is already ${card.status.toLowerCase()}, cannot cancel`);
    }

    return this.prisma.giftCard.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });
  }

  private async getCardOrThrow(tenantId: string, id: string) {
    const card = await this.prisma.giftCard.findFirst({ where: { id, tenantId } });
    if (!card) {
      throw new NotFoundException('Gift card not found');
    }
    return card;
  }
}
