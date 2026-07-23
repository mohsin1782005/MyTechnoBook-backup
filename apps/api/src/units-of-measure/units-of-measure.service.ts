import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class UnitsOfMeasureService {
  constructor(private prisma: PrismaService) {}

  async createUnit(
    tenantId: string,
    productId: string,
    name: string,
    conversionToBase: number,
    isBaseUnit: boolean,
  ) {
    const product = await this.prisma.product.findFirst({ where: { id: productId, tenantId } });
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (conversionToBase <= 0) {
      throw new BadRequestException('conversionToBase must be greater than zero');
    }

    if (isBaseUnit) {
      const existingBase = await this.prisma.unitOfMeasure.findFirst({
        where: { tenantId, productId, isBaseUnit: true },
      });
      if (existingBase) {
        throw new BadRequestException('This product already has a base unit');
      }
    }

    return this.prisma.unitOfMeasure.create({
      data: { tenantId, productId, name, conversionToBase, isBaseUnit },
    });
  }

  async getUnitsForProduct(tenantId: string, productId: string) {
    return this.prisma.unitOfMeasure.findMany({
      where: { tenantId, productId },
      orderBy: { isBaseUnit: 'desc' },
    });
  }

  async deleteUnit(tenantId: string, id: string) {
    const unit = await this.prisma.unitOfMeasure.findFirst({ where: { id, tenantId } });
    if (!unit) {
      throw new NotFoundException('Unit of measure not found');
    }

    await this.prisma.unitOfMeasure.delete({ where: { id } });
    return { success: true, message: 'Unit of measure deleted' };
  }
}
