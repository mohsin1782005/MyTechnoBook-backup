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

      const order = await tx.order.create({
        data: {
          tenantId,
          branchId: quotation.branchId,
          tillId,
          cashierId,
          customerId: quotation.customerId,
          paymentMethod: paymentMethod as any,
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

      return order;
    }, TRANSACTION_OPTIONS);
  }
}
