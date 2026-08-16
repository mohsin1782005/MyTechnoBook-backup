import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { CustomersService } from '../customers/customers.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

const PAYMENT_METHOD_ACCOUNT_CODE: Record<string, string> = {
  CASH: '1000',
  CARD: '1010',
  BANK: '1010',
  CREDIT: '1020',
};

// Tax build (Tier 1): same code as orders.service.ts's TAX_PAYABLE_ACCOUNT_CODE.
const TAX_PAYABLE_ACCOUNT_CODE = '2010';

function roundToCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}

@Injectable()
export class ReturnsService {
  constructor(
    private prisma: PrismaService,
    private accountingService: AccountingService,
    private customersService: CustomersService,
    private auditLogService: AuditLogService,
  ) {}

  async createReturn(
    tenantId: string,
    orderId: string,
    reason: string,
    processedBy: string,
    items: { productId: string; quantity: number }[],
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId },
      include: { items: true },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.status !== 'COMPLETED') {
      throw new BadRequestException('Only completed orders can have returns raised against them');
    }

    const existingReturns = await this.prisma.return.findMany({
      where: { tenantId, orderId, status: { not: 'REJECTED' } },
      include: { items: true },
    });

    const alreadyReturnedByProduct = new Map<string, number>();
    for (const existingReturn of existingReturns) {
      for (const item of existingReturn.items) {
        alreadyReturnedByProduct.set(
          item.productId,
          (alreadyReturnedByProduct.get(item.productId) ?? 0) + item.quantity,
        );
      }
    }

    const returnItemsData: {
      productId: string;
      quantity: number;
      unitPrice: number;
      subtotal: number;
      taxRateId: string | null;
      taxAmount: number;
    }[] = [];

    for (const requested of items) {
      if (requested.quantity <= 0) {
        throw new BadRequestException('Return quantity must be greater than zero');
      }

      const orderItem = order.items.find((i) => i.productId === requested.productId);
      if (!orderItem) {
        throw new BadRequestException(
          `Product ${requested.productId} was not part of this order`,
        );
      }

      const alreadyReturned = alreadyReturnedByProduct.get(requested.productId) ?? 0;
      const remainingReturnable = orderItem.quantity - alreadyReturned;

      if (requested.quantity > remainingReturnable) {
        throw new BadRequestException(
          `Cannot return ${requested.quantity} of product ${requested.productId} - only ${remainingReturnable} remaining returnable (${orderItem.quantity} purchased, ${alreadyReturned} already returned or pending)`,
        );
      }

      const unitPrice = Number(orderItem.unitPrice);
      // Tax build (Tier 1): prorated from the original line's tax, per unit
      // - a partial return only reverses the tax on the units actually
      // coming back, not the whole line's tax regardless of quantity.
      // orderItem.quantity is always > 0 (enforced at sale time), so this
      // division is safe. Untaxed items (taxAmount 0) naturally prorate to 0.
      const perUnitTax = Number(orderItem.taxAmount) / orderItem.quantity;
      returnItemsData.push({
        productId: requested.productId,
        quantity: requested.quantity,
        unitPrice,
        subtotal: unitPrice * requested.quantity,
        taxRateId: orderItem.taxRateId,
        taxAmount: roundToCents(perUnitTax * requested.quantity),
      });
    }

    const subtotalAmount = roundToCents(returnItemsData.reduce((sum, item) => sum + item.subtotal, 0));
    const taxAmount = roundToCents(returnItemsData.reduce((sum, item) => sum + item.taxAmount, 0));
    const totalAmount = roundToCents(subtotalAmount + taxAmount);

    return this.prisma.return.create({
      data: {
        tenantId,
        orderId,
        branchId: order.branchId,
        reason,
        status: 'PENDING',
        subtotal: subtotalAmount,
        taxAmount,
        totalAmount,
        processedBy,
        items: { create: returnItemsData },
      },
      include: { items: true },
    });
  }

  async getReturns(tenantId: string, branchId?: string, status?: string) {
    return this.prisma.return.findMany({
      where: {
        tenantId,
        ...(branchId && { branchId }),
        ...(status && { status: status as any }),
      },
      include: { items: { include: { product: true } }, order: true, branch: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getReturnById(tenantId: string, id: string) {
    const returnRecord = await this.prisma.return.findFirst({
      where: { id, tenantId },
      include: { items: { include: { product: true } }, order: true, branch: true },
    });

    if (!returnRecord) {
      throw new NotFoundException('Return not found');
    }

    return returnRecord;
  }

  async approveReturn(tenantId: string, id: string) {
    const returnRecord = await this.getReturnOrThrow(tenantId, id);

    if (returnRecord.status !== 'PENDING') {
      throw new BadRequestException('Only pending returns can be approved');
    }

    return this.prisma.return.update({
      where: { id },
      data: { status: 'APPROVED' },
    });
  }

  async rejectReturn(tenantId: string, id: string) {
    const returnRecord = await this.getReturnOrThrow(tenantId, id);

    if (returnRecord.status === 'COMPLETED' || returnRecord.status === 'REJECTED') {
      throw new BadRequestException(
        `Return is already ${returnRecord.status.toLowerCase()} and cannot be rejected`,
      );
    }

    return this.prisma.return.update({
      where: { id },
      data: { status: 'REJECTED' },
    });
  }

  async completeReturn(tenantId: string, id: string, processedBy: string) {
    const returnRecord = await this.prisma.return.findFirst({
      where: { id, tenantId },
      include: { items: true, order: true },
    });

    if (!returnRecord) {
      throw new NotFoundException('Return not found');
    }

    if (returnRecord.status !== 'APPROVED') {
      throw new BadRequestException('Only approved returns can be completed');
    }

    return this.prisma.$transaction(async (tx) => {
      for (const item of returnRecord.items) {
        const existing = await tx.branchInventory.findUnique({
          where: {
            branchId_productId: { branchId: returnRecord.branchId, productId: item.productId },
          },
        });

        if (existing) {
          await tx.branchInventory.update({
            where: {
              branchId_productId: { branchId: returnRecord.branchId, productId: item.productId },
            },
            data: { quantity: { increment: item.quantity } },
          });
        } else {
          await tx.branchInventory.create({
            data: {
              tenantId,
              branchId: returnRecord.branchId,
              productId: item.productId,
              quantity: item.quantity,
            },
          });
        }

        await tx.inventoryMovement.create({
          data: {
            tenantId,
            branchId: returnRecord.branchId,
            productId: item.productId,
            movementType: 'RETURN',
            quantity: item.quantity,
            referenceId: returnRecord.id,
            createdBy: processedBy,
          },
        });

        await tx.returnItem.update({
          where: { id: item.id },
          data: { restocked: true },
        });
      }

      const subtotalAmount = Number(returnRecord.subtotal);
      const taxAmount = Number(returnRecord.taxAmount);
      const totalAmount = Number(returnRecord.totalAmount);
      const creditAccountCode = PAYMENT_METHOD_ACCOUNT_CODE[returnRecord.order.paymentMethod];

      // Tax build (Tier 1): mirrors the sale's split, reversed - Dr Sales
      // Revenue for the pre-tax portion, Dr Tax Payable for the tax
      // portion (omitted at $0), Cr [tender] for the full refund. A return
      // against an order created before this field existed has taxAmount
      // 0/subtotal === totalAmount (see the schema backfill), so this
      // degrades to exactly the old single-line behavior for old data.
      const debitLines: { accountCode: string; direction: 'DEBIT'; amount: number }[] = [
        { accountCode: '4000', direction: 'DEBIT', amount: subtotalAmount },
      ];
      if (taxAmount > 0) {
        debitLines.push({ accountCode: TAX_PAYABLE_ACCOUNT_CODE, direction: 'DEBIT', amount: taxAmount });
      }

      await this.accountingService.createJournalEntry(
        tenantId,
        'RETURN',
        returnRecord.id,
        `Return processed for order ${returnRecord.orderId}`,
        processedBy,
        [
          ...debitLines,
          { accountCode: creditAccountCode, direction: 'CREDIT', amount: totalAmount },
        ],
        tx,
        returnRecord.branchId,
      );

      if (returnRecord.order.paymentMethod === 'CREDIT' && returnRecord.order.customerId) {
        await this.customersService.recordCreditRefund(
          tenantId,
          returnRecord.order.customerId,
          totalAmount,
          processedBy,
          returnRecord.orderId,
          undefined,
          tx,
        );
      }

      return tx.return.update({
        where: { id: returnRecord.id },
        data: { status: 'COMPLETED' },
      });
    }, TRANSACTION_OPTIONS).then(async (completed) => {
      // Audit-trail expansion (Tier 2/3 #2): logged after commit, same
      // pattern as ORDER_VOIDED - a best-effort side record, not part of
      // the atomic completion itself. Direct parity with that action: this
      // also reverses part of a sale's money/stock/journal effect, and
      // Section 5.2 deliberately removed this specific action's Manager
      // step-up requirement earlier this session, making an audit trail
      // here a meaningful compensating control.
      await this.auditLogService.log({
        tenantId,
        userId: processedBy,
        action: 'RETURN_COMPLETED',
        tableName: 'returns',
        recordId: returnRecord.id,
        oldData: { status: 'APPROVED' },
        newData: { status: 'COMPLETED', orderId: returnRecord.orderId },
      });
      return completed;
    });
  }

  private async getReturnOrThrow(tenantId: string, id: string) {
    const returnRecord = await this.prisma.return.findFirst({ where: { id, tenantId } });
    if (!returnRecord) {
      throw new NotFoundException('Return not found');
    }
    return returnRecord;
  }
}
