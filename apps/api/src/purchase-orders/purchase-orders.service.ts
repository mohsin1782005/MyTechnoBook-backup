import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SuppliersService } from '../suppliers/suppliers.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

@Injectable()
export class PurchaseOrdersService {
  constructor(
    private prisma: PrismaService,
    private suppliersService: SuppliersService,
  ) {}

  async createPurchaseOrder(
    tenantId: string,
    branchId: string,
    supplierId: string,
    createdBy: string,
    items: { productId: string; quantity: number; unitCost: number }[],
  ) {
    const totalAmount = items.reduce(
      (sum, item) => sum + item.quantity * item.unitCost,
      0,
    );

    return this.prisma.purchaseOrder.create({
      data: {
        tenantId,
        branchId,
        supplierId,
        createdBy,
        status: 'DRAFT',
        totalAmount,
        items: {
          create: items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            unitCost: item.unitCost,
            subtotal: item.quantity * item.unitCost,
          })),
        },
      },
      include: { items: true },
    });
  }

  async getPurchaseOrders(tenantId: string, branchId?: string, status?: string) {
    return this.prisma.purchaseOrder.findMany({
      where: {
        tenantId,
        ...(branchId && { branchId }),
        ...(status && { status: status as any }),
      },
      include: { items: { include: { product: true } }, supplier: true, branch: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getPurchaseOrderById(tenantId: string, id: string) {
    const po = await this.prisma.purchaseOrder.findFirst({
      where: { id, tenantId },
      include: { items: { include: { product: true } }, supplier: true, branch: true },
    });

    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }

    return po;
  }

  async sendPurchaseOrder(tenantId: string, id: string) {
    const po = await this.getPoOrThrow(tenantId, id);

    if (po.status !== 'DRAFT') {
      throw new BadRequestException('Only draft purchase orders can be sent');
    }

    return this.prisma.purchaseOrder.update({
      where: { id },
      data: { status: 'SENT' },
    });
  }

  async receivePurchaseOrder(tenantId: string, id: string, receivedBy: string) {
    const po = await this.prisma.purchaseOrder.findFirst({
      where: { id, tenantId },
      include: { items: true },
    });

    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }

    if (po.status !== 'SENT') {
      throw new BadRequestException('Only sent purchase orders can be received');
    }

    return this.prisma.$transaction(async (tx) => {
      for (const item of po.items) {
        const existing = await tx.branchInventory.findUnique({
          where: {
            branchId_productId: { branchId: po.branchId, productId: item.productId },
          },
        });

        if (existing) {
          await tx.branchInventory.update({
            where: {
              branchId_productId: { branchId: po.branchId, productId: item.productId },
            },
            data: { quantity: { increment: item.quantity } },
          });
        } else {
          await tx.branchInventory.create({
            data: {
              tenantId,
              branchId: po.branchId,
              productId: item.productId,
              quantity: item.quantity,
            },
          });
        }

        await tx.inventoryMovement.create({
          data: {
            tenantId,
            branchId: po.branchId,
            productId: item.productId,
            movementType: 'PURCHASE',
            quantity: item.quantity,
            referenceId: po.id,
            createdBy: receivedBy,
          },
        });
      }

      await this.suppliersService.recordPurchase(
        tenantId,
        po.supplierId,
        Number(po.totalAmount),
        receivedBy,
        po.id,
        undefined,
        tx,
      );

      return tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: 'RECEIVED' },
      });
    }, TRANSACTION_OPTIONS);
  }

  async cancelPurchaseOrder(tenantId: string, id: string) {
    const po = await this.getPoOrThrow(tenantId, id);

    if (po.status === 'RECEIVED' || po.status === 'CANCELLED') {
      throw new BadRequestException(
        `Purchase order is already ${po.status.toLowerCase()} and cannot be cancelled`,
      );
    }

    return this.prisma.purchaseOrder.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });
  }

  private async getPoOrThrow(tenantId: string, id: string) {
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id, tenantId } });
    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }
    return po;
  }
}
