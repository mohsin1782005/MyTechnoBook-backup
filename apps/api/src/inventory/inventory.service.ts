import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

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

  async getStockByBranch(tenantId: string, branchId: string) {
    return this.prisma.branchInventory.findMany({
      where: { tenantId, branchId },
      include: { product: true },
    });
  }

  async adjustStock(
    tenantId: string,
    branchId: string,
    productId: string,
    quantity: number,
    movementType: string,
    createdBy: string,
  ) {
    const existing = await this.prisma.branchInventory.findUnique({
      where: { branchId_productId: { branchId, productId } },
    });

    if (existing) {
      await this.prisma.branchInventory.update({
        where: { branchId_productId: { branchId, productId } },
        data: { quantity: { increment: quantity } },
      });
    } else {
      await this.prisma.branchInventory.create({
        data: { tenantId, branchId, productId, quantity },
      });
    }

    await this.prisma.inventoryMovement.create({
      data: {
        tenantId,
        branchId,
        productId,
        movementType: movementType as any,
        quantity,
        createdBy,
      },
    });

    return { success: true, message: 'Stock adjusted successfully' };
  }

  async getLowStock(tenantId: string, branchId: string, threshold = 10) {
    return this.prisma.branchInventory.findMany({
      where: {
        tenantId,
        branchId,
        quantity: { lte: threshold },
      },
      include: { product: true },
    });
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