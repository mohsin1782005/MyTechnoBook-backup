import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class OrdersService {
  constructor(private prisma: PrismaService) {}

  async createOrder(
    tenantId: string,
    branchId: string,
    tillId: string,
    cashierId: string,
    paymentMethod: string,
    items: { productId: string; quantity: number; unitPrice: number }[],
  ) {
    const totalAmount = items.reduce(
      (sum, item) => sum + item.quantity * item.unitPrice,
      0,
    );

    const order = await this.prisma.$transaction(async (tx) => {
      const newOrder = await tx.order.create({
        data: {
          tenantId,
          branchId,
          tillId,
          cashierId,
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

      return newOrder;
    });

    return order;
  }

  async getOrders(
    tenantId: string,
    branchId?: string,
    fromDate?: string,
    toDate?: string,
  ) {
    return this.prisma.order.findMany({
      where: {
        tenantId,
        ...(branchId && { branchId }),
        ...(fromDate && toDate && {
          createdAt: {
            gte: new Date(fromDate),
            lte: new Date(toDate),
          },
        }),
      },
      include: { items: { include: { product: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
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

    const total = orders.reduce(
      (sum, o) => sum + Number(o.totalAmount),
      0,
    );

    const byPaymentMethod = orders.reduce((acc, o) => {
      acc[o.paymentMethod] = (acc[o.paymentMethod] || 0) + Number(o.totalAmount);
      return acc;
    }, {} as Record<string, number>);

    return {
      totalSales: total,
      transactionCount: orders.length,
      byPaymentMethod,
    };
  }
}