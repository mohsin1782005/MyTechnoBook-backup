import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { CustomersService } from '../customers/customers.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { GiftCardsService } from '../gift-cards/gift-cards.service';
import { AuthService } from '../auth/auth.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

const PAYMENT_METHOD_ACCOUNT_CODE: Record<string, string> = {
  CASH: '1000',
  CARD: '1010',
  BANK: '1010',
  CREDIT: '1020',
};

// UI-HIGH-01 / LOW-05: same page-size convention as products.service.ts's
// DEFAULT_PAGE_SIZE/MAX_PAGE_SIZE.
const ORDERS_DEFAULT_PAGE_SIZE = 50;
const ORDERS_MAX_PAGE_SIZE = 100;
const MAX_DATE_RANGE_DAYS = 90;

@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService,
    private accountingService: AccountingService,
    private customersService: CustomersService,
    private loyaltyService: LoyaltyService,
    private giftCardsService: GiftCardsService,
    private authService: AuthService,
  ) {}

  async createOrder(
    tenantId: string,
    branchId: string,
    tillId: string,
    cashierId: string,
    paymentMethod: string,
    items: { productId: string; quantity: number; unitPrice: number }[],
    customerId?: string,
    giftCardAmount?: number,
    loyaltyPointsRedeemed?: number,
    // Earning is a per-sale choice, not an automatic side effect of having a customer
    // attached - undefined (no caller opinion, e.g. older scripts/tests) defaults to
    // true so existing behavior is unchanged; the POS checkbox sends an explicit value.
    awardLoyaltyPoints?: boolean,
  ) {
    if (paymentMethod === 'CREDIT' && !customerId) {
      throw new BadRequestException(
        'A customerId is required for credit sales',
      );
    }

    if (
      loyaltyPointsRedeemed !== undefined &&
      loyaltyPointsRedeemed > 0 &&
      !customerId
    ) {
      throw new BadRequestException(
        'A customerId is required to redeem loyalty points',
      );
    }

    const totalAmount = items.reduce(
      (sum, item) => sum + item.quantity * item.unitPrice,
      0,
    );

    if (
      giftCardAmount !== undefined &&
      (giftCardAmount < 0 || giftCardAmount > totalAmount)
    ) {
      throw new BadRequestException(
        'giftCardAmount must be between 0 and the order total',
      );
    }

    // Off means fully dormant - redemption/discount sources that change what's owed
    // must be rejected outright, not silently ignored, since the frontend already
    // shouldn't be offering them; a request that does anyway is either stale or wrong.
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { enabledFeatures: true },
    });
    const features =
      (tenant?.enabledFeatures as Record<string, boolean> | null) ?? {};
    const loyaltyEnabled = features.loyalty !== false;
    const giftCardsEnabled = features.giftCards !== false;

    if (giftCardAmount && giftCardAmount > 0 && !giftCardsEnabled) {
      throw new BadRequestException(
        'Gift cards are turned off for this business',
      );
    }
    if (loyaltyPointsRedeemed && loyaltyPointsRedeemed > 0 && !loyaltyEnabled) {
      throw new BadRequestException(
        'Loyalty points are turned off for this business',
      );
    }

    const order = await this.prisma.$transaction(async (tx) => {
      // Validate stock BEFORE creating the order or any order items, so an
      // insufficient line item rejects the whole sale with nothing written -
      // Prisma rolls back every write already made in this callback when it throws.
      // Quantities are aggregated per product first so two line items for the same
      // product in one cart are checked against their combined total, not separately.
      const requestedByProduct = new Map<string, number>();
      for (const item of items) {
        requestedByProduct.set(
          item.productId,
          (requestedByProduct.get(item.productId) ?? 0) + item.quantity,
        );
      }
      for (const [productId, requestedQuantity] of requestedByProduct) {
        const existingStock = await tx.branchInventory.findUnique({
          where: { branchId_productId: { branchId, productId } },
        });
        // A missing row means this branch has never received/adjusted this product -
        // that's genuinely zero units here, not "untracked", so it's treated the same
        // as insufficient stock rather than silently allowed through.
        const availableQuantity = existingStock?.quantity ?? 0;
        if (availableQuantity < requestedQuantity) {
          const product = await tx.product.findUnique({
            where: { id: productId },
            select: { name: true },
          });
          // Display-only clamp: the underlying quantity can be negative (stale/adjusted
          // data), but a cashier should never see a negative "available" count.
          const displayQuantity = Math.max(0, availableQuantity);
          throw new BadRequestException(
            `${product?.name ?? 'This product'}: only ${displayQuantity} unit${displayQuantity === 1 ? '' : 's'} available at this branch`,
          );
        }
      }

      const newOrder = await tx.order.create({
        data: {
          tenantId,
          branchId,
          tillId,
          cashierId,
          customerId,
          paymentMethod: paymentMethod as any,
          totalAmount,
          status: 'COMPLETED',
        },
      });

      await tx.orderItem.createMany({
        data: items.map((item) => ({
          orderId: newOrder.id,
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          subtotal: item.quantity * item.unitPrice,
        })),
      });

      for (const item of items) {
        const existing = await tx.branchInventory.findUnique({
          where: {
            branchId_productId: {
              branchId,
              productId: item.productId,
            },
          },
        });

        if (existing) {
          await tx.branchInventory.update({
            where: {
              branchId_productId: {
                branchId,
                productId: item.productId,
              },
            },
            data: { quantity: { decrement: item.quantity } },
          });
        }

        await tx.inventoryMovement.create({
          data: {
            tenantId,
            branchId,
            productId: item.productId,
            movementType: 'SALE',
            quantity: -item.quantity,
            referenceId: newOrder.id,
            createdBy: cashierId,
          },
        });
      }

      if (paymentMethod === 'CREDIT') {
        await this.customersService.recordCreditSale(
          tenantId,
          customerId!,
          totalAmount,
          cashierId,
          newOrder.id,
          undefined,
          tx,
        );
      }

      // Redeem before earning: a customer can't redeem points from the purchase that's
      // about to earn them. Unlike gift cards (redeemed via their own endpoint before
      // this call, then trusted here), the point count is redeemed right inside this
      // transaction and the currency value is always computed from the tenant's own
      // stored rate - never trusted from the request - so there's no window where
      // points are spent but the order fails, or vice versa.
      let loyaltyValueRedeemed = 0;
      if (loyaltyPointsRedeemed && loyaltyPointsRedeemed > 0) {
        const remainingAfterGiftCard = totalAmount - (giftCardAmount ?? 0);
        const { valueRedeemed } = await this.loyaltyService.redeemPoints(
          tenantId,
          customerId!,
          loyaltyPointsRedeemed,
          `Redeemed at checkout - order ${newOrder.id}`,
          newOrder.id,
          tx,
        );
        // Rounds to cents so a redemption whose computed value is a hair over the
        // remaining total (floating point) isn't rejected for fractions of a cent.
        if (
          Math.round(valueRedeemed * 100) >
          Math.round(remainingAfterGiftCard * 100)
        ) {
          throw new BadRequestException(
            `Redeeming ${loyaltyPointsRedeemed} points is worth more than the amount still owed on this sale`,
          );
        }
        loyaltyValueRedeemed = valueRedeemed;
      }

      if (customerId && loyaltyEnabled && awardLoyaltyPoints !== false) {
        const earnedPoints = await this.loyaltyService.calculateEarnedPoints(
          tenantId,
          totalAmount,
          tx,
        );
        if (earnedPoints > 0) {
          await this.loyaltyService.earnPoints(
            tenantId,
            customerId,
            earnedPoints,
            `Purchase - order ${newOrder.id}`,
            newOrder.id,
            tx,
          );
        }
      }

      const debitAccountCode = PAYMENT_METHOD_ACCOUNT_CODE[paymentMethod];

      // Splits the debit across every source that covered part of the sale, so the real
      // tender's account is never overstated by money that never actually arrived
      // through it - gift card and loyalty portions are parked in their own clearing
      // accounts instead. Revenue is still credited exactly once, for the full sale.
      const remainderAmount =
        totalAmount - (giftCardAmount ?? 0) - loyaltyValueRedeemed;
      const debitLines: {
        accountCode: string;
        direction: 'DEBIT';
        amount: number;
      }[] = [];
      if (remainderAmount > 0) {
        debitLines.push({
          accountCode: debitAccountCode,
          direction: 'DEBIT',
          amount: remainderAmount,
        });
      }
      if (giftCardAmount && giftCardAmount > 0) {
        debitLines.push({
          accountCode: '2020',
          direction: 'DEBIT',
          amount: giftCardAmount,
        });
      }
      if (loyaltyValueRedeemed > 0) {
        debitLines.push({
          accountCode: '2030',
          direction: 'DEBIT',
          amount: loyaltyValueRedeemed,
        });
      }

      await this.accountingService.createJournalEntry(
        tenantId,
        'ORDER',
        newOrder.id,
        `Sale - order ${newOrder.id}`,
        cashierId,
        [
          ...debitLines,
          { accountCode: '4000', direction: 'CREDIT', amount: totalAmount },
        ],
        tx,
      );

      return newOrder;
    }, TRANSACTION_OPTIONS);

    return order;
  }

  // Voids a completed sale: restocks inventory, posts a reversing journal entry,
  // and unwinds every ledger side-effect the original sale created (customer credit,
  // loyalty earn/redeem, gift-card redemption) - all append-only, mirroring the same
  // pattern Returns already uses, rather than editing or deleting the original rows.
  // Requires step-up password re-verification, enforced here (not trusted from the
  // frontend), before any of it runs.
  async voidOrder(
    tenantId: string,
    orderId: string,
    performedBy: string,
    performedByEmail: string,
    password: string,
    reason?: string,
  ) {
    // BadRequestException (400), not Unauthorized (401): the caller's JWT session is
    // still perfectly valid here - only the re-typed password was wrong. The frontend's
    // apiFetch treats every 401 as "session expired" and force-logs the user out, which
    // would be exactly the wrong reaction to a mistyped confirmation password.
    const passwordValid = await this.authService.verifyPassword(
      performedByEmail,
      password,
    );
    if (!passwordValid) {
      throw new BadRequestException('Password is incorrect');
    }

    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId },
      include: { items: true, returns: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.status === 'VOIDED') {
      throw new BadRequestException('This order has already been voided');
    }
    // A return already restocks and reverses its own portion of the sale - voiding on
    // top of that would double-reverse the same items/ledger entries. Blocked rather
    // than partially handled; a fully rejected-only return history is harmless.
    if (order.returns.some((r) => r.status !== 'REJECTED')) {
      throw new BadRequestException(
        'This order has an associated return and cannot be voided directly',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      for (const item of order.items) {
        const existing = await tx.branchInventory.findUnique({
          where: {
            branchId_productId: {
              branchId: order.branchId,
              productId: item.productId,
            },
          },
        });

        if (existing) {
          await tx.branchInventory.update({
            where: {
              branchId_productId: {
                branchId: order.branchId,
                productId: item.productId,
              },
            },
            data: { quantity: { increment: item.quantity } },
          });
        } else {
          await tx.branchInventory.create({
            data: {
              tenantId,
              branchId: order.branchId,
              productId: item.productId,
              quantity: item.quantity,
            },
          });
        }

        await tx.inventoryMovement.create({
          data: {
            tenantId,
            branchId: order.branchId,
            productId: item.productId,
            movementType: 'VOID',
            quantity: item.quantity,
            referenceId: order.id,
            createdBy: performedBy,
          },
        });
      }

      // Reversing entry: same accounts as the original sale, direction flipped -
      // standard bookkeeping practice, and it keeps the original entry untouched.
      const originalEntry = await tx.journalEntry.findFirst({
        where: { tenantId, referenceType: 'ORDER', referenceId: order.id },
        include: { lines: { include: { account: true } } },
      });
      if (originalEntry) {
        const flippedLines = originalEntry.lines.map((line) => ({
          accountCode: line.account.code,
          direction:
            line.direction === 'DEBIT'
              ? ('CREDIT' as const)
              : ('DEBIT' as const),
          amount: Number(line.amount),
        }));
        await this.accountingService.createJournalEntry(
          tenantId,
          'ORDER_VOID',
          order.id,
          `Void of order ${order.id}`,
          performedBy,
          flippedLines,
          tx,
        );
      }

      if (order.paymentMethod === 'CREDIT' && order.customerId) {
        await this.customersService.recordCreditRefund(
          tenantId,
          order.customerId,
          Number(order.totalAmount),
          performedBy,
          order.id,
          'Order voided',
          tx,
        );
      }

      const loyaltyTxns = await tx.loyaltyTransaction.findMany({
        where: { tenantId, orderId: order.id },
      });
      for (const loyaltyTxn of loyaltyTxns) {
        const account = await tx.loyaltyAccount.findUnique({
          where: { id: loyaltyTxn.loyaltyAccountId },
        });
        if (!account) continue;

        if (loyaltyTxn.points > 0) {
          // Was an earn - reverse it by redeeming the same points back out. Fails
          // (and rolls back the whole void) if the customer already spent them
          // elsewhere, since there'd be nothing left to take back.
          await this.loyaltyService.redeemPoints(
            tenantId,
            account.customerId,
            loyaltyTxn.points,
            `Reversed - order ${order.id} voided`,
            order.id,
            tx,
          );
        } else if (loyaltyTxn.points < 0) {
          // Was a redemption - give the points back.
          await this.loyaltyService.earnPoints(
            tenantId,
            account.customerId,
            -loyaltyTxn.points,
            `Reversed - order ${order.id} voided`,
            order.id,
            tx,
          );
        }
      }

      await this.giftCardsService.reverseRedemptionsForOrder(
        tenantId,
        order.id,
        performedBy,
        tx,
      );

      return tx.order.update({
        where: { id: order.id },
        data: {
          status: 'VOIDED',
          voidedAt: new Date(),
          voidedBy: performedBy,
          voidReason: reason,
        },
      });
    }, TRANSACTION_OPTIONS);
  }

  // UI-HIGH-01: was hard-capped at the most recent 50 orders with no way to
  // reach anything older - now real page/pageSize pagination, same
  // {data,total,page,pageSize} envelope convention as GET /products.
  // LOW-05: a fromDate+toDate range wider than MAX_DATE_RANGE_DAYS is
  // rejected outright rather than silently running an unbounded query.
  async getOrders(
    tenantId: string,
    branchId?: string,
    fromDate?: string,
    toDate?: string,
    page = 1,
    pageSize = ORDERS_DEFAULT_PAGE_SIZE,
  ) {
    if (fromDate && toDate) {
      const spanDays =
        (new Date(toDate).getTime() - new Date(fromDate).getTime()) /
        (1000 * 60 * 60 * 24);
      if (spanDays > MAX_DATE_RANGE_DAYS) {
        throw new BadRequestException(
          `Date range too wide - please narrow it to ${MAX_DATE_RANGE_DAYS} days or less.`,
        );
      }
    }

    const safePageSize = Math.min(Math.max(pageSize, 1), ORDERS_MAX_PAGE_SIZE);
    const safePage = Math.max(page, 1);

    const where = {
      tenantId,
      ...(branchId && { branchId }),
      ...(fromDate &&
        toDate && {
          createdAt: {
            gte: new Date(fromDate),
            lte: new Date(toDate),
          },
        }),
    };

    const [data, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: { items: { include: { product: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (safePage - 1) * safePageSize,
        take: safePageSize,
      }),
      this.prisma.order.count({ where }),
    ]);

    return { data, total, page: safePage, pageSize: safePageSize };
  }

  async getTodaySales(tenantId: string, branchId?: string) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const orders = await this.prisma.order.findMany({
      where: {
        tenantId,
        ...(branchId && { branchId }),
        createdAt: { gte: today, lt: tomorrow },
        status: 'COMPLETED',
      },
    });

    const total = orders.reduce((sum, o) => sum + Number(o.totalAmount), 0);

    const byPaymentMethod = orders.reduce(
      (acc, o) => {
        acc[o.paymentMethod] =
          (acc[o.paymentMethod] || 0) + Number(o.totalAmount);
        return acc;
      },
      {} as Record<string, number>,
    );

    return {
      totalSales: total,
      transactionCount: orders.length,
      byPaymentMethod,
    };
  }

  // For the Admin Dashboard's custom date-range picker. Unlike getOrders/getTodaySales,
  // this aggregates in the database (aggregate + groupBy) rather than fetching every
  // matching row and reducing in Node - a custom range could span far more orders than
  // "today" ever would, so this stays cheap regardless of how wide the range is.
  async getSalesSummary(
    tenantId: string,
    branchId?: string,
    fromDate?: string,
    toDate?: string,
  ) {
    const where = {
      tenantId,
      status: 'COMPLETED' as const,
      ...(branchId && { branchId }),
      ...(fromDate &&
        toDate && {
          createdAt: {
            gte: new Date(fromDate),
            lte: new Date(toDate),
          },
        }),
    };

    const [aggregate, byMethod] = await Promise.all([
      this.prisma.order.aggregate({
        where,
        _sum: { totalAmount: true },
        _count: true,
      }),
      this.prisma.order.groupBy({
        by: ['paymentMethod'],
        where,
        _sum: { totalAmount: true },
      }),
    ]);

    return {
      totalSales: Number(aggregate._sum.totalAmount ?? 0),
      transactionCount: aggregate._count,
      byPaymentMethod: Object.fromEntries(
        byMethod.map((m) => [m.paymentMethod, Number(m._sum.totalAmount ?? 0)]),
      ),
    };
  }
}
