import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ProductBatchesService {
  constructor(private prisma: PrismaService) {}

  async createBatch(
    tenantId: string,
    productId: string,
    branchId: string,
    batchNumber: string,
    quantity: number,
    expiryDate?: string,
  ) {
    const product = await this.prisma.product.findFirst({ where: { id: productId, tenantId } });
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (quantity <= 0) {
      throw new BadRequestException('Quantity must be greater than zero');
    }

    return this.prisma.productBatch.create({
      data: {
        tenantId,
        productId,
        branchId,
        batchNumber,
        quantity,
        expiryDate: expiryDate ? new Date(expiryDate) : undefined,
      },
    });
  }

  async getBatches(tenantId: string, productId?: string, branchId?: string) {
    return this.prisma.productBatch.findMany({
      where: {
        tenantId,
        ...(productId && { productId }),
        ...(branchId && { branchId }),
      },
      include: { product: true, branch: true },
      orderBy: { expiryDate: 'asc' },
    });
  }

  async getBatchById(tenantId: string, id: string) {
    const batch = await this.prisma.productBatch.findFirst({
      where: { id, tenantId },
      include: { product: true, branch: true },
    });
    if (!batch) {
      throw new NotFoundException('Product batch not found');
    }
    return batch;
  }

  async getExpiringSoon(tenantId: string, days: number) {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + days);

    return this.prisma.productBatch.findMany({
      where: {
        tenantId,
        expiryDate: { not: null, lte: cutoff },
        quantity: { gt: 0 },
      },
      include: { product: true, branch: true },
      orderBy: { expiryDate: 'asc' },
    });
  }

  async adjustQuantity(tenantId: string, id: string, delta: number) {
    const batch = await this.prisma.productBatch.findFirst({ where: { id, tenantId } });
    if (!batch) {
      throw new NotFoundException('Product batch not found');
    }

    const newQuantity = batch.quantity + delta;
    if (newQuantity < 0) {
      throw new BadRequestException(
        `Adjustment would make batch quantity negative (current ${batch.quantity}, delta ${delta})`,
      );
    }

    return this.prisma.productBatch.update({
      where: { id },
      data: { quantity: newQuantity },
    });
  }

  async deleteBatch(tenantId: string, id: string) {
    const batch = await this.prisma.productBatch.findFirst({ where: { id, tenantId } });
    if (!batch) {
      throw new NotFoundException('Product batch not found');
    }

    await this.prisma.productBatch.delete({ where: { id } });
    return { success: true, message: 'Product batch deleted' };
  }
}
