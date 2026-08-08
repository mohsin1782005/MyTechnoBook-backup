import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

// Mirrors the products list: the frontend omits pageSize and reads it back off the
// response, so the backend stays the single source of truth for the default.
const DEFAULT_INVENTORY_PAGE_SIZE =
  Number(process.env.INVENTORY_DEFAULT_PAGE_SIZE) || 50;
const MAX_INVENTORY_PAGE_SIZE = 100;

@Injectable()
export class InventoryService {
  constructor(private prisma: PrismaService) {}

  async getStockAcrossBranches(tenantId: string, productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const branches = await this.prisma.branch.findMany({
      where: { tenantId },
      include: {
        inventory: {
          where: { productId },
        },
      },
      orderBy: { name: 'asc' },
    });

    return {
      product: {
        id: product.id,
        name: product.name,
        sku: product.sku,
        barcode: product.barcode,
      },
      branches: branches.map((branch) => ({
        branchId: branch.id,
        branchName: branch.name,
        quantity: branch.inventory[0]?.quantity ?? 0,
      })),
      totalQuantity: branches.reduce(
        (sum, branch) => sum + (branch.inventory[0]?.quantity ?? 0),
        0,
      ),
    };
  }

  // isActive:true on the product relation - a product that fell back to deactivated
  // (couldn't be hard-deleted because this very BranchInventory row references it, see
  // deleteProduct()) would otherwise keep showing up here indefinitely even though it's
  // already gone from Product Catalog and POS search, which is exactly the
  // inconsistency that flagged this gap.
  async getStockByBranch(tenantId: string, branchId: string) {
    return this.prisma.branchInventory.findMany({
      where: { tenantId, branchId, product: { isActive: true } },
      include: { product: true },
    });
  }

  /**
   * Paginated, searchable, ordered version of getStockByBranch for the Inventory by
   * Branch screen. Added alongside the original rather than changing it: a branch in
   * the real business holds thousands of SKUs, so returning every row unordered isn't
   * usable, but the plain-array endpoint above stays as-is for existing callers.
   */
  async getStockByBranchPaged(
    tenantId: string,
    branchId: string,
    search?: string,
    page = 1,
    pageSize = DEFAULT_INVENTORY_PAGE_SIZE,
  ) {
    const safePageSize = Math.min(Math.max(pageSize, 1), MAX_INVENTORY_PAGE_SIZE);
    const safePage = Math.max(page, 1);

    const where = {
      tenantId,
      branchId,
      // Same isActive:true reasoning as getStockByBranch above - merged into one
      // `product` filter with the search condition rather than two separate relation
      // filters, which Prisma would otherwise treat as requiring both independently
      // anyway, but this keeps it explicit as a single source of truth for the clause.
      product: {
        isActive: true,
        ...(search && { name: { contains: search, mode: 'insensitive' as const } }),
      },
    };

    const [data, total] = await Promise.all([
      this.prisma.branchInventory.findMany({
        where,
        include: { product: true },
        orderBy: { product: { name: 'asc' } },
        skip: (safePage - 1) * safePageSize,
        take: safePageSize,
      }),
      this.prisma.branchInventory.count({ where }),
    ]);

    return { data, total, page: safePage, pageSize: safePageSize };
  }

  async adjustStock(
    tenantId: string,
    branchId: string,
    productId: string,
    quantity: number,
    movementType: string,
    createdBy: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.branchInventory.findUnique({
        where: { branchId_productId: { branchId, productId } },
      });

      if (existing) {
        await tx.branchInventory.update({
          where: { branchId_productId: { branchId, productId } },
          data: { quantity: { increment: quantity } },
        });
      } else {
        await tx.branchInventory.create({
          data: { tenantId, branchId, productId, quantity },
        });
      }

      await tx.inventoryMovement.create({
        data: {
          tenantId,
          branchId,
          productId,
          movementType: movementType as any,
          quantity,
          createdBy,
        },
      });
    });

    return { success: true, message: 'Stock adjusted successfully' };
  }

  // Same isActive:true reasoning as getStockByBranch above - a deactivated product
  // shouldn't trigger a "running low" alert on the dashboards either.
  async getLowStock(tenantId: string, branchId: string, threshold = 10) {
    return this.prisma.branchInventory.findMany({
      where: {
        tenantId,
        branchId,
        quantity: { lte: threshold },
        product: { isActive: true },
      },
      include: { product: true },
    });
  }

  // UI-CRIT-06: inventory valuation report. Value = on-hand quantity *
  // Product.costPrice (the weighted average - see purchase-orders.service.ts's
  // receivePurchaseOrder), at this branch. A product with no purchase history
  // yet (costPrice still its create-time default) values at whatever was set
  // there, which may be 0 - not treated as an error, just an honestly-priced
  // gap the owner can see and fix by entering a starting cost.
  async getValuation(tenantId: string, branchId: string) {
    const rows = await this.prisma.branchInventory.findMany({
      where: {
        tenantId,
        branchId,
        quantity: { gt: 0 },
        product: { isActive: true },
      },
      include: { product: true },
    });

    const items = rows
      .map((r) => ({
        productId: r.productId,
        name: r.product.name,
        quantity: r.quantity,
        costPrice: Number(r.product.costPrice),
        value: r.quantity * Number(r.product.costPrice),
      }))
      .sort((a, b) => b.value - a.value);

    return {
      items,
      totalValue: items.reduce((sum, i) => sum + i.value, 0),
    };
  }

  async transferStock(
    tenantId: string,
    fromBranchId: string,
    toBranchId: string,
    productId: string,
    quantity: number,
    createdBy: string,
  ) {
    await this.adjustStock(
      tenantId, fromBranchId, productId,
      -quantity, 'TRANSFER_OUT', createdBy,
    );

    await this.adjustStock(
      tenantId, toBranchId, productId,
      quantity, 'TRANSFER_IN', createdBy,
    );

    return { success: true, message: 'Stock transferred successfully' };
  }
}