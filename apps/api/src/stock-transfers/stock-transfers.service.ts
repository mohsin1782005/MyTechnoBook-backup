import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

@Injectable()
export class StockTransfersService {
  constructor(private prisma: PrismaService) {}

  async initiateTransfer(
    tenantId: string,
    fromBranchId: string,
    toBranchId: string,
    productId: string,
    quantity: number,
    initiatedBy: string,
  ) {
    if (fromBranchId === toBranchId) {
      throw new BadRequestException('Source and destination branch must be different');
    }

    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be greater than zero');
    }

    return this.prisma.stockTransfer.create({
      data: {
        tenantId,
        fromBranchId,
        toBranchId,
        productId,
        quantity,
        status: 'PENDING',
        initiatedBy,
      },
    });
  }

  async getTransfers(tenantId: string, branchId?: string, status?: string) {
    return this.prisma.stockTransfer.findMany({
      where: {
        tenantId,
        ...(status && { status: status as any }),
        ...(branchId && {
          OR: [{ fromBranchId: branchId }, { toBranchId: branchId }],
        }),
      },
      include: { product: true, fromBranch: true, toBranch: true },
      orderBy: { initiatedAt: 'desc' },
    });
  }

  async getTransferById(tenantId: string, id: string) {
    const transfer = await this.prisma.stockTransfer.findFirst({
      where: { id, tenantId },
      include: { product: true, fromBranch: true, toBranch: true },
    });

    if (!transfer) {
      throw new NotFoundException('Stock transfer not found');
    }

    return transfer;
  }

  async dispatchTransfer(tenantId: string, id: string, dispatchedBy: string) {
    const transfer = await this.prisma.stockTransfer.findFirst({
      where: { id, tenantId },
    });

    if (!transfer) {
      throw new NotFoundException('Stock transfer not found');
    }

    if (transfer.status !== 'PENDING') {
      throw new BadRequestException('Only pending transfers can be dispatched');
    }

    return this.prisma.$transaction(async (tx) => {
      const stock = await tx.branchInventory.findUnique({
        where: {
          branchId_productId: {
            branchId: transfer.fromBranchId,
            productId: transfer.productId,
          },
        },
      });

      if (!stock || stock.quantity < transfer.quantity) {
        throw new BadRequestException(
          'Insufficient stock at source branch to dispatch this transfer',
        );
      }

      await tx.branchInventory.update({
        where: {
          branchId_productId: {
            branchId: transfer.fromBranchId,
            productId: transfer.productId,
          },
        },
        data: { quantity: { decrement: transfer.quantity } },
      });

      await tx.inventoryMovement.create({
        data: {
          tenantId,
          branchId: transfer.fromBranchId,
          productId: transfer.productId,
          movementType: 'TRANSFER_OUT',
          quantity: -transfer.quantity,
          referenceId: transfer.id,
          createdBy: dispatchedBy,
        },
      });

      return tx.stockTransfer.update({
        where: { id: transfer.id },
        data: { status: 'IN_TRANSIT' },
      });
    }, TRANSACTION_OPTIONS);
  }

  async receiveTransfer(tenantId: string, id: string, receivedBy: string) {
    const transfer = await this.prisma.stockTransfer.findFirst({
      where: { id, tenantId },
    });

    if (!transfer) {
      throw new NotFoundException('Stock transfer not found');
    }

    if (transfer.status !== 'IN_TRANSIT') {
      throw new BadRequestException('Only in-transit transfers can be received');
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.branchInventory.findUnique({
        where: {
          branchId_productId: {
            branchId: transfer.toBranchId,
            productId: transfer.productId,
          },
        },
      });

      if (existing) {
        await tx.branchInventory.update({
          where: {
            branchId_productId: {
              branchId: transfer.toBranchId,
              productId: transfer.productId,
            },
          },
          data: { quantity: { increment: transfer.quantity } },
        });
      } else {
        await tx.branchInventory.create({
          data: {
            tenantId,
            branchId: transfer.toBranchId,
            productId: transfer.productId,
            quantity: transfer.quantity,
          },
        });
      }

      await tx.inventoryMovement.create({
        data: {
          tenantId,
          branchId: transfer.toBranchId,
          productId: transfer.productId,
          movementType: 'TRANSFER_IN',
          quantity: transfer.quantity,
          referenceId: transfer.id,
          createdBy: receivedBy,
        },
      });

      return tx.stockTransfer.update({
        where: { id: transfer.id },
        data: { status: 'COMPLETED', receivedBy, receivedAt: new Date() },
      });
    }, TRANSACTION_OPTIONS);
  }

  async cancelTransfer(tenantId: string, id: string, cancelledBy: string) {
    const transfer = await this.prisma.stockTransfer.findFirst({
      where: { id, tenantId },
    });

    if (!transfer) {
      throw new NotFoundException('Stock transfer not found');
    }

    if (transfer.status === 'COMPLETED' || transfer.status === 'CANCELLED') {
      throw new BadRequestException(
        `Transfer is already ${transfer.status.toLowerCase()} and cannot be cancelled`,
      );
    }

    if (transfer.status === 'PENDING') {
      return this.prisma.stockTransfer.update({
        where: { id: transfer.id },
        data: { status: 'CANCELLED' },
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.branchInventory.findUnique({
        where: {
          branchId_productId: {
            branchId: transfer.fromBranchId,
            productId: transfer.productId,
          },
        },
      });

      if (existing) {
        await tx.branchInventory.update({
          where: {
            branchId_productId: {
              branchId: transfer.fromBranchId,
              productId: transfer.productId,
            },
          },
          data: { quantity: { increment: transfer.quantity } },
        });
      } else {
        await tx.branchInventory.create({
          data: {
            tenantId,
            branchId: transfer.fromBranchId,
            productId: transfer.productId,
            quantity: transfer.quantity,
          },
        });
      }

      await tx.inventoryMovement.create({
        data: {
          tenantId,
          branchId: transfer.fromBranchId,
          productId: transfer.productId,
          movementType: 'ADJUSTMENT',
          quantity: transfer.quantity,
          referenceId: transfer.id,
          createdBy: cancelledBy,
        },
      });

      return tx.stockTransfer.update({
        where: { id: transfer.id },
        data: { status: 'CANCELLED' },
      });
    }, TRANSACTION_OPTIONS);
  }
}
