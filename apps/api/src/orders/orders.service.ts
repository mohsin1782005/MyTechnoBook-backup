import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { CustomersService } from '../customers/customers.service';
import { LoyaltyService } from '../loyalty/loyalty.service';
import { GiftCardsService } from '../gift-cards/gift-cards.service';
import { AuthService } from '../auth/auth.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { CurrencyRatesService } from '../currency-rates/currency-rates.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

const PAYMENT_METHOD_ACCOUNT_CODE: Record<string, string> = {
  CASH: '1000',
  CARD: '1010',
  BANK: '1010',
  CREDIT: '1020',
};

// Tax build (Tier 1): the one Chart of Accounts code every tax journal
// posting goes through - see accounting.service.ts's seedChartOfAccounts.
const TAX_PAYABLE_ACCOUNT_CODE = '2010';

// Standard half-up cents rounding for a tax line - avoids floating-point
// drift (e.g. 15.005 vs 15.004999999) ever reaching the database or a
// receipt. Used everywhere a tax amount is computed from a percentage.
function roundToCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}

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
    private auditLogService: AuditLogService,
    private currencyRatesService: CurrencyRatesService,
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
    // UI-POS-1.4: only a CASHIER caller needs step-up below - a Manager/Admin
    // completing the sale themselves already is the required authority.
    // Both params are optional so every existing caller (test scripts hitting
    // this via HTTP without them) is unaffected.
    callerRole?: string,
    managerStepUp?: { email: string; password: string },
    // Multi-currency build (Tier 2/3 #4): the ISO 4217 code of the
    // alternate currency actually handed over, e.g. "ZWL" - undefined (the
    // default, every existing caller) means paid in the tenant's own base
    // currency, byte-identical to before this build. CASH-only: card/bank
    // settle into whatever currency that account is denominated in
    // (nothing this app can convert), and CREDIT isn't a physical tender
    // at all - see the schema comment on Order.tenderedCurrency.
    tenderedCurrency?: string,
  ) {
    if (paymentMethod === 'CREDIT' && !customerId) {
      throw new BadRequestException(
        'A customerId is required for credit sales',
      );
    }

    if (tenderedCurrency && paymentMethod !== 'CASH') {
      throw new BadRequestException(
        'A tendered currency can only be set for CASH payments',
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

    // UI-POS-1.4: same step-up *mechanism* as voidOrder() below (re-verify a
    // password against Supabase directly, never trust the frontend alone),
    // but this checks a *different* person's credentials - the cashier
    // isn't themselves the required authority for these three actions.
    const requiresManagerStepUp =
      callerRole === 'CASHIER' &&
      (paymentMethod === 'CREDIT' ||
        (giftCardAmount !== undefined && giftCardAmount > 0) ||
        (loyaltyPointsRedeemed !== undefined && loyaltyPointsRedeemed > 0));

    if (requiresManagerStepUp) {
      if (!managerStepUp?.email || !managerStepUp?.password) {
        throw new BadRequestException(
          'Manager approval is required for credit sales, gift card redemption, or loyalty point redemption.',
        );
      }
      const credentialsValid = await this.authService.verifyPassword(
        managerStepUp.email,
        managerStepUp.password,
      );
      if (!credentialsValid) {
        throw new BadRequestException(
          'Manager approval failed - incorrect email or password.',
        );
      }
      const approver = await this.prisma.user.findFirst({
        where: { tenantId, email: managerStepUp.email, isActive: true },
      });
      if (
        !approver ||
        (approver.role !== 'MANAGER' && approver.role !== 'ADMIN')
      ) {
        throw new BadRequestException(
          'Manager approval failed - that account is not an active manager or admin for this business.',
        );
      }
    }

    // Tax build (Tier 1): one fetch, before the transaction opens - each
    // item's tax rate is resolved from its product's CURRENT taxRateId
    // assignment (never trusted from the request/frontend, same discipline
    // as loyalty's redemption value). A product with no rate assigned
    // (taxRateId null) or an inactive rate contributes $0 tax, so a tenant
    // that's never touched Tax Rates gets byte-identical totals to before
    // this feature existed. Computed once here and reused inside the
    // transaction below rather than re-querying - a rate can't change
    // mid-request, and this keeps the whole calculation in one place.
    const products = await this.prisma.product.findMany({
      where: { id: { in: [...new Set(items.map((i) => i.productId))] }, tenantId },
      include: { taxRate: true },
    });
    const productById = new Map(products.map((p) => [p.id, p]));

    const itemsWithTax = items.map((item) => {
      const product = productById.get(item.productId);
      const rate = product?.taxRate?.isActive ? Number(product.taxRate.rate) : 0;
      const subtotal = item.quantity * item.unitPrice;
      const taxAmount = roundToCents(subtotal * (rate / 100));
      return {
        ...item,
        subtotal,
        taxAmount,
        taxRateId: rate > 0 ? (product!.taxRate!.id) : null,
      };
    });

    const subtotalAmount = roundToCents(
      itemsWithTax.reduce((sum, item) => sum + item.subtotal, 0),
    );
    const taxAmount = roundToCents(
      itemsWithTax.reduce((sum, item) => sum + item.taxAmount, 0),
    );
    // totalAmount is the grand total (subtotal + tax) - every downstream use
    // (gift card cap, credit owed, remainder charged to the real tender)
    // deliberately uses this, not subtotalAmount, since a customer paying
    // by any method owes the full tax-inclusive amount. Loyalty earning is
    // the one deliberate exception - see calculateEarnedPoints below.
    const totalAmount = roundToCents(subtotalAmount + taxAmount);

    // Multi-currency build (Tier 2/3 #4): resolved before the transaction
    // opens, same as the tax rates above - a rate can't change mid-request,
    // and this keeps the rate-lookup query outside the transaction's
    // critical section (relevant after the concurrency work done for
    // sequential numbering - every extra query inside the transaction is
    // extra time the tenant-counter row's lock is held). Throws (not a
    // silent fallback) if the currency isn't currently accepted - see
    // CurrencyRatesService.getActiveRateOrThrow.
    let tenderedAmountInCurrency: number | undefined;
    let exchangeRateUsed: number | undefined;
    if (tenderedCurrency) {
      const rate = await this.currencyRatesService.getActiveRateOrThrow(tenantId, tenderedCurrency);
      exchangeRateUsed = Number(rate.rateToBase);
      tenderedAmountInCurrency = roundToCents(totalAmount * exchangeRateUsed);
    }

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

      // Sequential numbering build (Tier 2/3 #1): orderNumber is deliberately
      // NOT assigned here - see the very end of this transaction, right
      // before commit, for why and how.
      const newOrder = await tx.order.create({
        data: {
          tenantId,
          branchId,
          tillId,
          cashierId,
          customerId,
          paymentMethod: paymentMethod as any,
          subtotal: subtotalAmount,
          taxAmount,
          totalAmount,
          tenderedCurrency: tenderedCurrency?.toUpperCase(),
          exchangeRateUsed,
          tenderedAmountInCurrency,
          status: 'COMPLETED',
        },
      });

      await tx.orderItem.createMany({
        data: itemsWithTax.map((item) => ({
          orderId: newOrder.id,
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          subtotal: item.subtotal,
          taxRateId: item.taxRateId,
          taxAmount: item.taxAmount,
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
        // Tax build (Tier 1), deliberate policy call: earning is based on
        // subtotalAmount (pre-tax), not the tax-inclusive totalAmount.
        // Standard retail-loyalty practice is to reward what the customer
        // actually paid the business for goods, not the tax collected on
        // the government's behalf and passed straight through to Tax
        // Payable - rewarding tax would effectively pay the customer a
        // percentage of money that was never the business's to begin with.
        // For any product with no tax rate assigned (the default, and the
        // only case that existed before this feature), subtotalAmount ===
        // totalAmount, so this is a no-op change for untaxed sales.
        const earnedPoints = await this.loyaltyService.calculateEarnedPoints(
          tenantId,
          subtotalAmount,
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

      // Tax build (Tier 1): Sales Revenue is credited for the pre-tax
      // subtotal only now, never the tax-inclusive total - tax collected on
      // a government's behalf was never the business's revenue. Tax Payable
      // is credited separately for the tax portion (omitted entirely when
      // $0, same "don't post a zero line" convention as the debit lines
      // above) - same split-credit pattern this entry already uses for
      // gift-card/loyalty on the debit side. Total debits still equal total
      // credits: remainderAmount + giftCardAmount + loyaltyValueRedeemed ===
      // totalAmount === subtotalAmount + taxAmount, unchanged by this split.
      const creditLines: { accountCode: string; direction: 'CREDIT'; amount: number }[] = [
        { accountCode: '4000', direction: 'CREDIT', amount: subtotalAmount },
      ];
      if (taxAmount > 0) {
        creditLines.push({ accountCode: TAX_PAYABLE_ACCOUNT_CODE, direction: 'CREDIT', amount: taxAmount });
      }

      await this.accountingService.createJournalEntry(
        tenantId,
        'ORDER',
        newOrder.id,
        `Sale - order ${newOrder.id}`,
        cashierId,
        [...debitLines, ...creditLines],
        tx,
        branchId,
      );

      // Sequential numbering build (Tier 2/3 #1): the tenant-counter UPDATE
      // is a hot row - EVERY order for this tenant writes it, so it's the
      // one statement in this whole transaction guaranteed to contend with
      // every other concurrent checkout. Postgres holds that row's lock
      // from this UPDATE until COMMIT, so doing it here (the last write,
      // immediately before the transaction ends) instead of up near the
      // top - where it sat during initial development - shrinks the lock's
      // hold time from "this entire multi-step transaction" down to "two
      // statements." Verified this mattered, not just theory: with the
      // increment done early, 10 concurrent checkouts against one tenant
      // produced real P2028 "transaction already closed" failures (the
      // whole transaction, held open behind the queued lock, outlived the
      // 20s timeout) - see scripts/test-sequential-numbering-e2e.ts's
      // concurrency section. Moved here, the same test passes clean.
      // Still fully gapless: this UPDATE is still inside the transaction,
      // so a failure anywhere above still rolls it back with everything
      // else - see Tenant.nextOrderNumber's schema comment.
      const tenantCounter = await tx.tenant.update({
        where: { id: tenantId },
        data: { nextOrderNumber: { increment: 1 } },
        select: { nextOrderNumber: true },
      });
      const assignedOrderNumber = tenantCounter.nextOrderNumber - 1;
      const orderNumber = `INV-${String(assignedOrderNumber).padStart(6, '0')}`;

      return tx.order.update({
        where: { id: newOrder.id },
        data: { orderNumber },
      });
    }, TRANSACTION_OPTIONS);

    return order;
  }

  // Voids a completed sale: restocks inventory, posts a reversing journal entry,
  // and unwinds every ledger side-effect the original sale created (customer credit,
  // loyalty earn/redeem, gift-card redemption) - all append-only, mirroring the same
  // pattern Returns already uses, rather than editing or deleting the original rows.
  // Requires step-up re-verification for a MANAGER caller (Admin approval -
  // see below), enforced here (not trusted from the frontend), before any
  // of it runs. An ADMIN caller needs none at all (Section 5.3).
  async voidOrder(
    tenantId: string,
    orderId: string,
    performedBy: string,
    callerRole: string,
    reason?: string,
    adminStepUp?: { email?: string; password?: string },
  ) {
    // Section 5.2/5.3: replaces the old unconditional self-password-
    // re-verification. Admin is the top of the chain and no longer proves
    // anything to void an order (5.3 - was previously required to re-type
    // their own password too, with no role exemption at all). A Manager
    // now needs Admin approval instead of self-verifying (5.2's "tier
    // above" - a Manager could otherwise void a sale and pocket the cash
    // with nobody else's sign-off). CASHIER can't reach this endpoint at
    // all (@Roles on the controller), so no third branch is needed here.
    await this.authService.requireStepUpForManager(
      callerRole,
      tenantId,
      adminStepUp,
    );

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

    return this.prisma
      .$transaction(async (tx) => {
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
            `Void of ${order.orderNumber ?? order.id}`,
            performedBy,
            flippedLines,
            tx,
            order.branchId,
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
      }, TRANSACTION_OPTIONS)
      .then(async (voidedOrder) => {
        // LOW-01: logged after the transaction commits, not inside it - this is a
        // best-effort side record of the outcome, not part of the atomic void itself.
        await this.auditLogService.log({
          tenantId,
          userId: performedBy,
          action: 'ORDER_VOIDED',
          tableName: 'orders',
          recordId: order.id,
          oldData: { status: order.status },
          newData: { status: 'VOIDED', reason: reason ?? null },
        });
        return voidedOrder;
      });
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
        // "Processed by" (Order History) - just the name, kept minimal.
        // cashierId is required and users are never hard-deleted (soft
        // delete via deletedAt - see the Ex-Staff work), so this relation
        // always resolves, even for a since-deactivated/deleted staff
        // member.
        include: {
          items: { include: { product: true } },
          cashier: { select: { name: true } },
        },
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

  // Milestone 5 (AI Dashboard): the one gap found against the chatbot's 6
  // question categories - nothing in this codebase previously aggregated
  // sales by cashier at all. Same groupBy shape as getSalesSummary above,
  // just grouped by cashierId instead of paymentMethod. Prisma's groupBy
  // can't join, so cashier names are resolved in a second, small query
  // against just the ids that came back (never the whole User table).
  async getSalesByCashier(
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

    const byCashier = await this.prisma.order.groupBy({
      by: ['cashierId'],
      where,
      _sum: { totalAmount: true },
      _count: true,
    });

    const cashiers = await this.prisma.user.findMany({
      where: { id: { in: byCashier.map((c) => c.cashierId) } },
      select: { id: true, name: true },
    });
    const nameById = new Map(cashiers.map((c) => [c.id, c.name]));

    return byCashier
      .map((c) => ({
        cashierId: c.cashierId,
        cashierName: nameById.get(c.cashierId) ?? 'Unknown',
        totalSales: Number(c._sum.totalAmount ?? 0),
        transactionCount: c._count,
      }))
      .sort((a, b) => b.totalSales - a.totalSales);
  }

  // UI-CRIT-01 (analytics dashboard): daily revenue for the trend line.
  // Prisma's query builder has no date-truncation, so this is raw SQL - same
  // precedent as products.service.ts's getProductBundle. Built with
  // Prisma.sql fragments (never string-concatenated) so the optional
  // branchId filter stays parameterized, not interpolated.
  //
  // tzOffsetMinutes shifts "createdAt" (stored UTC) to the viewer's local
  // time before truncating to a day, per JS's Date.getTimezoneOffset()
  // convention (UTC minus local, in minutes - e.g. -300 for UTC+5) - found
  // via a live self-test where an order backdated to a specific local hour
  // landed on the wrong day/hour bucket without this. Nothing in the schema
  // stores a per-tenant timezone (see LiveClock.tsx's own precedent of using
  // the browser's local time rather than a stored one), so the caller's own
  // offset is what the frontend sends; defaults to 0 (UTC) for any caller
  // that omits it, matching the pre-fix behaviour rather than silently
  // changing results for existing callers.
  async getRevenueTrend(
    tenantId: string,
    branchId?: string,
    fromDate?: string,
    toDate?: string,
    tzOffsetMinutes = 0,
  ) {
    const range = resolveDateRange(fromDate, toDate);
    const branchFilter = branchId
      ? Prisma.sql`AND "branchId" = ${branchId}`
      : Prisma.empty;
    const localCreatedAt = Prisma.sql`("createdAt" - (${tzOffsetMinutes} * INTERVAL '1 minute'))`;

    const rows = await this.prisma.$queryRaw<
      Array<{ day: Date; revenue: string | null; count: bigint }>
    >(Prisma.sql`
      SELECT
        date_trunc('day', ${localCreatedAt}) AS day,
        SUM("totalAmount") AS revenue,
        COUNT(*) AS count
      FROM orders
      WHERE "tenantId" = ${tenantId}
        AND status = 'COMPLETED'
        AND "createdAt" BETWEEN ${range.from} AND ${range.to}
        ${branchFilter}
      GROUP BY day
      ORDER BY day ASC
    `);

    return rows.map((r) => ({
      date: r.day.toISOString().slice(0, 10),
      revenue: Number(r.revenue ?? 0),
      transactionCount: Number(r.count),
    }));
  }

  // UI-CRIT-01: top N products by revenue. A plain Prisma groupBy with a
  // relation filter (OrderItem has no tenantId of its own - it's reached via
  // the parent Order) rather than raw SQL, since groupBy already supports
  // ordering by an aggregate and relation where-filters natively.
  async getTopProducts(
    tenantId: string,
    branchId?: string,
    fromDate?: string,
    toDate?: string,
    limit = 5,
  ) {
    const range = resolveDateRange(fromDate, toDate);
    const safeLimit = Math.min(Math.max(limit, 1), 20);

    const grouped = await this.prisma.orderItem.groupBy({
      by: ['productId'],
      where: {
        order: {
          tenantId,
          status: 'COMPLETED',
          ...(branchId && { branchId }),
          createdAt: { gte: range.from, lte: range.to },
        },
      },
      _sum: { subtotal: true, quantity: true },
      orderBy: { _sum: { subtotal: 'desc' } },
      take: safeLimit,
    });

    if (grouped.length === 0) return [];

    const products = await this.prisma.product.findMany({
      where: { id: { in: grouped.map((g) => g.productId) } },
      select: { id: true, name: true },
    });
    const nameById = new Map(products.map((p) => [p.id, p.name]));

    return grouped.map((g) => ({
      productId: g.productId,
      name: nameById.get(g.productId) ?? 'Unknown product',
      revenue: Number(g._sum.subtotal ?? 0),
      quantitySold: g._sum.quantity ?? 0,
    }));
  }

  // UI-CRIT-01: revenue collapsed by hour-of-day (0-23) across the whole
  // range - "which hours are busiest overall", not a per-calendar-hour
  // series, hence EXTRACT(HOUR) rather than date_trunc. Raw SQL for the
  // same reason as getRevenueTrend. Always returns all 24 hours (zero-filled)
  // so the frontend heatmap doesn't have to reconstruct missing buckets.
  // tzOffsetMinutes: see getRevenueTrend's comment - this is the chart
  // "which hours are busiest, for staffing" is actually built for, so
  // getting this wrong (UTC hour instead of store-local hour) would have
  // made every recommendation from it wrong for any tenant not in UTC.
  async getHourlySales(
    tenantId: string,
    branchId?: string,
    fromDate?: string,
    toDate?: string,
    tzOffsetMinutes = 0,
  ) {
    const range = resolveDateRange(fromDate, toDate);
    const branchFilter = branchId
      ? Prisma.sql`AND "branchId" = ${branchId}`
      : Prisma.empty;
    const localCreatedAt = Prisma.sql`("createdAt" - (${tzOffsetMinutes} * INTERVAL '1 minute'))`;

    const rows = await this.prisma.$queryRaw<
      Array<{ hour: number; revenue: string | null; count: bigint }>
    >(Prisma.sql`
      SELECT
        EXTRACT(HOUR FROM ${localCreatedAt})::int AS hour,
        SUM("totalAmount") AS revenue,
        COUNT(*) AS count
      FROM orders
      WHERE "tenantId" = ${tenantId}
        AND status = 'COMPLETED'
        AND "createdAt" BETWEEN ${range.from} AND ${range.to}
        ${branchFilter}
      GROUP BY hour
    `);

    const byHour = new Map(
      rows.map((r) => [
        r.hour,
        { revenue: Number(r.revenue ?? 0), transactionCount: Number(r.count) },
      ]),
    );
    return Array.from({ length: 24 }, (_, hour) => ({
      hour,
      revenue: byHour.get(hour)?.revenue ?? 0,
      transactionCount: byHour.get(hour)?.transactionCount ?? 0,
    }));
  }

  // UI-CRIT-01: revenue by branch, for the ADMIN-only multi-branch
  // comparison chart. Plain Prisma groupBy (branchId is a real column on
  // Order, no raw SQL needed), then a follow-up query for branch names -
  // the same two-query pattern products.service.ts's searchProducts uses
  // for attaching branch stock, not a single joined query.
  async getRevenueByBranch(
    tenantId: string,
    fromDate?: string,
    toDate?: string,
  ) {
    const range = resolveDateRange(fromDate, toDate);

    const grouped = await this.prisma.order.groupBy({
      by: ['branchId'],
      where: {
        tenantId,
        status: 'COMPLETED',
        createdAt: { gte: range.from, lte: range.to },
      },
      _sum: { totalAmount: true },
      _count: true,
    });

    const branches = await this.prisma.branch.findMany({
      where: { id: { in: grouped.map((g) => g.branchId) } },
      select: { id: true, name: true },
    });
    const nameById = new Map(branches.map((b) => [b.id, b.name]));

    return grouped
      .map((g) => ({
        branchId: g.branchId,
        name: nameById.get(g.branchId) ?? 'Unknown branch',
        revenue: Number(g._sum.totalAmount ?? 0),
        transactionCount: g._count,
      }))
      .sort((a, b) => b.revenue - a.revenue);
  }

  // UI-CRIT-06: COGS = sum(quantity sold * product's CURRENT costPrice) over
  // completed orders in range. Deliberately uses the live costPrice, not a
  // cost-at-time-of-sale snapshot - Product.costPrice is a running weighted
  // average (see receivePurchaseOrder), not a per-transaction ledger, so
  // there's no historical cost to look back at. That means COGS for a past
  // period will drift slightly if costs have changed since - a documented
  // simplification of weighted-average costing, not a bug. No dedicated
  // report exists yet to feed this into (that's feature/financial-statements,
  // not built) - this is a standalone, ready-to-consume figure for whenever
  // a P&L view is built on top of it.
  async getCogs(
    tenantId: string,
    branchId?: string,
    fromDate?: string,
    toDate?: string,
  ) {
    const range = resolveDateRange(fromDate, toDate);
    const where = {
      order: {
        tenantId,
        status: 'COMPLETED' as const,
        ...(branchId && { branchId }),
        createdAt: { gte: range.from, lte: range.to },
      },
    };

    const [items, revenueAgg] = await Promise.all([
      this.prisma.orderItem.findMany({
        where,
        select: { quantity: true, product: { select: { costPrice: true } } },
      }),
      this.prisma.order.aggregate({
        where: {
          tenantId,
          status: 'COMPLETED',
          ...(branchId && { branchId }),
          createdAt: { gte: range.from, lte: range.to },
        },
        _sum: { totalAmount: true },
      }),
    ]);

    const cogs = items.reduce(
      (sum, i) => sum + i.quantity * Number(i.product.costPrice),
      0,
    );
    const revenue = Number(revenueAgg._sum.totalAmount ?? 0);
    const grossProfit = revenue - cogs;

    return {
      revenue,
      cogs,
      grossProfit,
      grossMarginPct: revenue > 0 ? (grossProfit / revenue) * 100 : 0,
    };
  }
}

// Shared by the four analytics endpoints above: defaults to the last 30 days
// when no range is given, so a chart never runs an unbounded full-table scan.
function resolveDateRange(
  fromDate?: string,
  toDate?: string,
): { from: Date; to: Date } {
  if (fromDate && toDate) {
    return { from: new Date(fromDate), to: new Date(toDate) };
  }
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 30);
  return { from, to };
}
