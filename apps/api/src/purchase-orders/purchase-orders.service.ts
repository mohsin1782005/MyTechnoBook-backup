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

        // UI-CRIT-06: weighted-average cost, recalculated on every receipt.
        // Chosen over FIFO because there's no batch-level cost lot to consume
        // in order - ProductBatch tracks quantity/expiry only, no cost field
        // (same "no cost data to do more" constraint already documented for
        // that model) - so a single running average on Product.costPrice is
        // the only costing method this schema actually supports without a
        // bigger change. Weighted across ALL branches' on-hand quantity
        // (tenant-wide, like unitPrice already is), not just this receipt's
        // branch - a second branch's stock of the same product still came in
        // at some cost and belongs in the average. A negative on-hand
        // quantity (possible from prior adjustments, per InventoryService's
        // own comments) is floored at 0 for the weighting only, so it can't
        // invert the math - it never changes what's actually stored.
        const priorQtyAgg = await tx.branchInventory.aggregate({
          where: { tenantId, productId: item.productId },
          _sum: { quantity: true },
        });
        const priorQty = Math.max(0, priorQtyAgg._sum.quantity ?? 0);
        const product = await tx.product.findUnique({
          where: { id: item.productId },
          select: { costPrice: true },
        });
        const priorCost = Number(product?.costPrice ?? 0);
        const newQty = priorQty + item.quantity;
        const newCostPrice =
          newQty > 0
            ? (priorQty * priorCost + item.quantity * Number(item.unitCost)) / newQty
            : Number(item.unitCost);
        await tx.product.update({
          where: { id: item.productId },
          data: { costPrice: newCostPrice },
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
        po.branchId,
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
