import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SuppliersService } from '../suppliers/suppliers.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

@Injectable()
export class PurchaseOrdersService {
  constructor(
    private prisma: PrismaService,
    private suppliersService: SuppliersService,
    private auditLogService: AuditLogService,
  ) {}

  async createPurchaseOrder(
    tenantId: string,
    branchId: string,
    supplierId: string,
    createdBy: string,
    // Section 4.5: unitCost is optional - a line with no cost yet
    // contributes 0 to totalAmount until it's resolved at receive time.
    items: { productId: string; quantity: number; unitCost?: number }[],
  ) {
    const totalAmount = items.reduce(
      (sum, item) => sum + item.quantity * (item.unitCost ?? 0),
      0,
    );

    // Sequential numbering build (Tier 2/3 #1): same atomic get-and-increment
    // pattern as orders.service.ts's createOrder, including the same "assign
    // the number as the LAST write, right before commit" ordering - see the
    // long comment in createOrder for why (the tenant counter row is a hot
    // row every checkout/PO contends on, so minimizing how long its lock is
    // held under this transaction matters even here, where the rest of the
    // work is already small). Wrapped in a transaction (this endpoint
    // previously had none) purely so a failed create can't consume a
    // number; nothing else here needed transactional protection before this.
    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.create({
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
              unitCost: item.unitCost ?? null,
              subtotal: item.unitCost != null ? item.quantity * item.unitCost : null,
            })),
          },
        },
      });

      const tenantCounter = await tx.tenant.update({
        where: { id: tenantId },
        data: { nextPoNumber: { increment: 1 } },
        select: { nextPoNumber: true },
      });
      const assignedPoNumber = tenantCounter.nextPoNumber - 1;
      const poNumber = `PO-${String(assignedPoNumber).padStart(6, '0')}`;

      return tx.purchaseOrder.update({
        where: { id: po.id },
        data: { poNumber },
        include: { items: true },
      });
    }, TRANSACTION_OPTIONS);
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

  async receivePurchaseOrder(
    tenantId: string,
    id: string,
    receivedBy: string,
    // Section 4.5: fills in cost for any line that was left blank at
    // creation time. Keyed by PurchaseOrderItem.id, not productId - a PO
    // could in principle carry duplicate product lines and the item id is
    // already what the detail response exposes.
    costOverrides?: { itemId: string; unitCost: number }[],
  ) {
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

    // Confirmed decision (ROADMAP 4.5): receiving blocks entirely until
    // every line has a resolved cost - inventory valuation and the
    // AP/supplier-ledger posting below both need a real number, not a
    // fabricated one.
    const overrideMap = new Map((costOverrides ?? []).map((o) => [o.itemId, o.unitCost]));
    const resolvedCosts = new Map<string, number>();
    const missingItemIds: string[] = [];
    for (const item of po.items) {
      const resolved = item.unitCost != null ? Number(item.unitCost) : overrideMap.get(item.id);
      if (resolved == null || Number.isNaN(resolved) || resolved < 0) {
        missingItemIds.push(item.id);
      } else {
        resolvedCosts.set(item.id, resolved);
      }
    }
    if (missingItemIds.length > 0) {
      throw new BadRequestException(
        `Enter a cost for every line before receiving - missing for item(s): ${missingItemIds.join(', ')}`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      let receivedTotal = 0;

      for (const item of po.items) {
        const unitCost = resolvedCosts.get(item.id)!;
        receivedTotal += item.quantity * unitCost;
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
            ? (priorQty * priorCost + item.quantity * unitCost) / newQty
            : unitCost;
        await tx.product.update({
          where: { id: item.productId },
          data: { costPrice: newCostPrice },
        });

        // Section 4.5: persist the resolved cost back onto the line so a
        // previously-blank item reads correctly forever after, instead of
        // permanently showing "no cost" once it's actually been received.
        await tx.purchaseOrderItem.update({
          where: { id: item.id },
          data: { unitCost, subtotal: item.quantity * unitCost },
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

      // Section 4.5: uses the freshly-resolved receivedTotal, not the
      // (possibly stale/partial) po.totalAmount computed at creation time -
      // that stored figure could still reflect a null-cost item as 0.
      await this.suppliersService.recordPurchase(
        tenantId,
        po.supplierId,
        receivedTotal,
        receivedBy,
        po.id,
        undefined,
        tx,
        po.branchId,
      );

      return tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: 'RECEIVED', totalAmount: receivedTotal },
      });
    }, TRANSACTION_OPTIONS).then(async (received) => {
      // Audit-trail expansion (Tier 2/3 #2): logged after commit, same
      // pattern as ORDER_VOIDED - the largest supplier-side financial event
      // in this system (creates an AP liability + inventory increase in
      // one shot), worth a trail of who received it and for how much.
      await this.auditLogService.log({
        tenantId,
        userId: receivedBy,
        action: 'PURCHASE_ORDER_RECEIVED',
        tableName: 'purchase_orders',
        recordId: po.id,
        oldData: { status: 'SENT' },
        newData: { status: 'RECEIVED', totalAmount: received.totalAmount, poNumber: po.poNumber },
      });
      return received;
    });
  }

  async cancelPurchaseOrder(tenantId: string, id: string, cancelledBy: string) {
    const po = await this.getPoOrThrow(tenantId, id);

    if (po.status === 'RECEIVED' || po.status === 'CANCELLED') {
      throw new BadRequestException(
        `Purchase order is already ${po.status.toLowerCase()} and cannot be cancelled`,
      );
    }

    const cancelled = await this.prisma.purchaseOrder.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });

    // Audit-trail expansion (Tier 2/3 #2): could otherwise be used to
    // quietly walk back a placed commitment with no trace.
    await this.auditLogService.log({
      tenantId,
      userId: cancelledBy,
      action: 'PURCHASE_ORDER_CANCELLED',
      tableName: 'purchase_orders',
      recordId: id,
      oldData: { status: po.status },
      newData: { status: 'CANCELLED', poNumber: po.poNumber },
    });

    return cancelled;
  }

  private async getPoOrThrow(tenantId: string, id: string) {
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id, tenantId } });
    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }
    return po;
  }
}
