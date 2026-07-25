import { Injectable, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ProductSerialsService {
  constructor(private prisma: PrismaService) {}

  async registerSerial(tenantId: string, productId: string, branchId: string, serialNumber: string) {
    const product = await this.prisma.product.findFirst({ where: { id: productId, tenantId } });
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const existing = await this.prisma.productSerial.findUnique({
      where: { tenantId_serialNumber: { tenantId, serialNumber } },
    });
    if (existing) {
      throw new ConflictException('This serial number is already registered for this tenant');
    }

    return this.prisma.productSerial.create({
      data: { tenantId, productId, branchId, serialNumber, status: 'IN_STOCK' },
    });
  }

  async getSerials(tenantId: string, productId?: string, branchId?: string, status?: string) {
    return this.prisma.productSerial.findMany({
      where: {
        tenantId,
        ...(productId && { productId }),
        ...(branchId && { branchId }),
        ...(status && { status: status as any }),
      },
      include: { product: true, branch: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getSerialById(tenantId: string, id: string) {
    const serial = await this.prisma.productSerial.findFirst({
      where: { id, tenantId },
      include: { product: true, branch: true, order: true },
    });
    if (!serial) {
      throw new NotFoundException('Product serial not found');
    }
    return serial;
  }

  async sellSerial(tenantId: string, id: string, orderId: string) {
    const serial = await this.getSerialOrThrow(tenantId, id);

    if (serial.status !== 'IN_STOCK') {
      throw new BadRequestException(`Serial is ${serial.status.toLowerCase()}, not IN_STOCK - cannot sell`);
    }

    const order = await this.prisma.order.findFirst({ where: { id: orderId, tenantId } });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return this.prisma.productSerial.update({
      where: { id },
      data: { status: 'SOLD', orderId },
    });
  }

  async returnSerial(tenantId: string, id: string) {
    const serial = await this.getSerialOrThrow(tenantId, id);

    if (serial.status !== 'SOLD') {
      throw new BadRequestException(`Serial is ${serial.status.toLowerCase()}, not SOLD - cannot return`);
    }

    return this.prisma.productSerial.update({
      where: { id },
      data: { status: 'RETURNED' },
    });
  }

  async restockSerial(tenantId: string, id: string, branchId?: string) {
    const serial = await this.getSerialOrThrow(tenantId, id);

    if (serial.status !== 'RETURNED') {
      throw new BadRequestException(`Serial is ${serial.status.toLowerCase()}, not RETURNED - cannot restock`);
    }

    return this.prisma.productSerial.update({
      where: { id },
      data: {
        status: 'IN_STOCK',
        orderId: null,
        ...(branchId && { branchId }),
      },
    });
  }

  async transferSerial(tenantId: string, id: string, toBranchId: string) {
    const serial = await this.getSerialOrThrow(tenantId, id);

    if (serial.status !== 'IN_STOCK') {
      throw new BadRequestException(`Serial is ${serial.status.toLowerCase()}, not IN_STOCK - cannot transfer`);
    }

    return this.prisma.productSerial.update({
      where: { id },
      data: { branchId: toBranchId },
    });
  }

  private async getSerialOrThrow(tenantId: string, id: string) {
    const serial = await this.prisma.productSerial.findFirst({ where: { id, tenantId } });
    if (!serial) {
      throw new NotFoundException('Product serial not found');
    }
    return serial;
  }
}
