import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

@Injectable()
export class QuotationsService {
  constructor(private prisma: PrismaService) {}

  async createQuotation(
    tenantId: string,
    branchId: string,
    createdBy: string,
    customerId: string | undefined,
    items: { productId: string; quantity: number; unitPrice: number }[],
  ) {
    const totalAmount = items.reduce(
      (sum, item) => sum + item.quantity * item.unitPrice,
      0,
    );

    return this.prisma.quotation.create({
      data: {
        tenantId,
        branchId,
        customerId,
        createdBy,
        status: 'DRAFT',
        totalAmount,
        items: {
          create: items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            subtotal: item.quantity * item.unitPrice,
          })),
        },
      },
      include: { items: true },
    });
  }

  // Section 14.1: `createdBy` is only ever passed for a CASHIER caller (see
  // the controller) - ADMIN/MANAGER keep seeing every quotation at the
  // branch/tenant scope they already had. A Cashier previously had no way
  // to find their own past unconverted drafts again once they navigated
  // away from the one they'd just created (GET /quotations was
  // ADMIN/MANAGER-only); this narrows their view to their own quotations
  // rather than opening the full list to them.
  async getQuotations(
    tenantId: string,
    branchId?: string,
    status?: string,
    createdBy?: string,
  ) {
    return this.prisma.quotation.findMany({
      where: {
        tenantId,
        ...(branchId && { branchId }),
        ...(status && { status: status as any }),
        ...(createdBy && { createdBy }),
      },
      include: { items: { include: { product: true } }, customer: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getQuotationById(tenantId: string, id: string) {
    const quotation = await this.prisma.quotation.findFirst({
      where: { id, tenantId },
      include: { items: { include: { product: true } }, customer: true },
    });

    if (!quotation) {
      throw new NotFoundException('Quotation not found');
    }

    return quotation;
  }

  async convertToOrder(
    tenantId: string,
    id: string,
    tillId: string,
    cashierId: string,
    paymentMethod: string,
  ) {
    const quotation = await this.prisma.quotation.findFirst({
      where: { id, tenantId },
      include: { items: true },
    });

    if (!quotation) {
      throw new NotFoundException('Quotation not found');
    }

    if (quotation.status === 'CONVERTED') {
      throw new BadRequestException('Quotation has already been converted');
    }

    if (quotation.status === 'EXPIRED') {
      throw new BadRequestException('Quotation has expired');
    }

    return this.prisma.$transaction(async (tx) => {
      for (const item of quotation.items) {
        const stock = await tx.branchInventory.findUnique({
          where: {
            branchId_productId: {
              branchId: quotation.branchId,
              productId: item.productId,
            },
          },
        });

        if (!stock || stock.quantity < item.quantity) {
          throw new BadRequestException(
            `Insufficient stock for product ${item.productId}`,
          );
        }
      }

      // Sequential numbering build (Tier 2/3 #1): this is a SECOND, separate
      // order-creation path from orders.service.ts's createOrder - it
      // pre-dates the Tax build and was never wired into it (no
      // taxRateId/taxAmount on QuotationItem, no AccountingService injected
      // into this module at all - confirmed while adding numbering here,
      // not a change made by this build). Fixed to the minimum needed for
      // numbering correctness only:
      //  1. orderNumber - same atomic counter as createOrder (assigned as
      //     the LAST write, right before commit - see the long comment in
      //     createOrder for why that ordering matters for lock contention),
      //     so a quotation-converted sale isn't a silent gap in the sequence.
      //  2. subtotal - set equal to totalAmount (taxAmount stays its 0
      //     default) so the documented "subtotal + taxAmount = totalAmount"
      //     invariant (every Order row, old and new) actually holds here
      //     too - previously this path left subtotal at 0 while totalAmount
      //     was the full quotation total, silently breaking that invariant.
      // NOT fixed here, flagged for a separate decision instead: this path
      // still posts no journal entry whatsoever (Sales Revenue is never
      // credited, no tender account is ever debited for a converted
      // quotation) and still can't apply a product's tax rate - both are
      // pre-existing gaps, not something introduced by or in scope for
      // sequential numbering, and fixing them means changing what hits the
      // books for every tenant using quotations.
      const order = await tx.order.create({
        data: {
          tenantId,
          branchId: quotation.branchId,
          tillId,
          cashierId,
          customerId: quotation.customerId,
          paymentMethod: paymentMethod as any,
          subtotal: quotation.totalAmount,
          totalAmount: quotation.totalAmount,
          status: 'COMPLETED',
        },
      });

      await tx.orderItem.createMany({
        data: quotation.items.map((item) => ({
          orderId: order.id,
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          subtotal: item.subtotal,
        })),
      });

      for (const item of quotation.items) {
        await tx.branchInventory.update({
          where: {
            branchId_productId: {
              branchId: quotation.branchId,
              productId: item.productId,
            },
          },
          data: { quantity: { decrement: item.quantity } },
        });

        await tx.inventoryMovement.create({
          data: {
            tenantId,
            branchId: quotation.branchId,
            productId: item.productId,
            movementType: 'SALE',
            quantity: -item.quantity,
            referenceId: order.id,
            createdBy: cashierId,
          },
        });
      }

      await tx.quotation.update({
        where: { id: quotation.id },
        data: { status: 'CONVERTED', convertedOrderId: order.id },
      });

      const tenantCounter = await tx.tenant.update({
        where: { id: tenantId },
        data: { nextOrderNumber: { increment: 1 } },
        select: { nextOrderNumber: true },
      });
      const assignedOrderNumber = tenantCounter.nextOrderNumber - 1;
      const orderNumber = `INV-${String(assignedOrderNumber).padStart(6, '0')}`;

      return tx.order.update({
        where: { id: order.id },
        data: { orderNumber },
      });
    }, TRANSACTION_OPTIONS);
  }
}
