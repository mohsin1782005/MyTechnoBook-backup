import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

type PrismaTx = Prisma.TransactionClient;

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
      throw new ConflictException(
        'A gift card with this code already exists for this tenant',
      );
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
    const card = await this.prisma.giftCard.findUnique({
      where: { tenantId_code: { tenantId, code } },
    });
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

  async redeem(
    tenantId: string,
    id: string,
    amount: number,
    createdBy: string,
    orderId?: string,
  ) {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }

    const card = await this.getCardOrThrow(tenantId, id);

    if (card.status !== 'ACTIVE') {
      throw new BadRequestException(
        `Gift card is ${card.status.toLowerCase()}, cannot redeem`,
      );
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

  // Reverses every gift-card redemption tied to a voided order - append-only, same as
  // redeem(): a new transaction crediting the amount back, never editing the original.
  // Runs inside the caller's void transaction so it can never partially apply.
  async reverseRedemptionsForOrder(
    tenantId: string,
    orderId: string,
    createdBy: string,
    tx: PrismaTx,
  ) {
    const redemptions = await tx.giftCardTransaction.findMany({
      where: { tenantId, orderId },
    });

    for (const redemption of redemptions) {
      const card = await tx.giftCard.findFirst({
        where: { id: redemption.giftCardId, tenantId },
      });
      if (!card) continue;

      const amount = Number(redemption.amount);
      const balanceAfter = Number(card.currentBalance) + amount;

      await tx.giftCardTransaction.create({
        data: {
          tenantId,
          giftCardId: card.id,
          orderId,
          amount: -amount,
          balanceAfter,
          createdBy,
        },
      });

      await tx.giftCard.update({
        where: { id: card.id },
        data: {
          currentBalance: balanceAfter,
          // A card that fully redeemed out (REDEEMED) is reactivated once its balance
          // is restored; a manually CANCELLED card is left alone - voiding the sale
          // doesn't un-cancel a card someone deliberately cancelled.
          ...(card.status === 'REDEEMED' && { status: 'ACTIVE' }),
        },
      });
    }
  }

  // Real, permanent delete - same try-delete/fall-back-to-cancel pattern as products'
  // deleteProduct(). GiftCardTransaction has a plain FK to GiftCard with no
  // onDelete: Cascade, so Postgres rejects the delete (P2003) the moment any
  // redemption/reversal transaction references this card - that's the one case deleting
  // it would corrupt history (an old transaction pointing at a card that no longer
  // exists), so it falls back to CANCELLED instead. Unconditional, unlike
  // cancelGiftCard() (which only allows cancelling from ACTIVE) - this always ends in
  // CANCELLED regardless of current status, mirroring deleteProduct's unconditional
  // isActive:false rather than erroring on an edge case (e.g. already REDEEMED) that a
  // delete attempt shouldn't get blocked by.
  async deleteGiftCard(tenantId: string, id: string) {
    const card = await this.getCardOrThrow(tenantId, id);

    try {
      await this.prisma.giftCard.delete({ where: { id } });
      return { deleted: true, code: card.code };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        await this.prisma.giftCard.update({ where: { id }, data: { status: 'CANCELLED' } });
        return { deleted: false, code: card.code };
      }
      throw err;
    }
  }

  async cancelGiftCard(tenantId: string, id: string) {
    const card = await this.getCardOrThrow(tenantId, id);

    if (card.status !== 'ACTIVE') {
      throw new BadRequestException(
        `Gift card is already ${card.status.toLowerCase()}, cannot cancel`,
      );
    }

    return this.prisma.giftCard.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });
  }

  private async getCardOrThrow(tenantId: string, id: string) {
    const card = await this.prisma.giftCard.findFirst({
      where: { id, tenantId },
    });
    if (!card) {
      throw new NotFoundException('Gift card not found');
    }
    return card;
  }
}
