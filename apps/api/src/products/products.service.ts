import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Queue } from 'bullmq';

@Injectable()
export class ProductsService {
  private csvQueue: Queue;

  constructor(private prisma: PrismaService) {
    this.csvQueue = new Queue('csv-import', {
      connection: { url: process.env.REDIS_URL },
    });
  }

  async searchProducts(tenantId: string, search?: string, barcode?: string) {
    if (barcode) {
      return this.prisma.product.findFirst({
        where: { tenantId, barcode, isActive: true },
      });
    }

    return this.prisma.product.findMany({
      where: {
        tenantId,
        isActive: true,
        ...(search && {
          name: { contains: search, mode: 'insensitive' },
        }),
      },
      take: 20,
    });
  }

  async getProductById(tenantId: string, id: string) {
    const product = await this.prisma.product.findFirst({ where: { id, tenantId } });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return product;
  }

  async updateProduct(
    tenantId: string,
    id: string,
    data: {
      name?: string;
      sku?: string;
      barcode?: string;
      unitPrice?: number;
      category?: string;
      isActive?: boolean;
    },
  ) {
    await this.getProductById(tenantId, id);

    return this.prisma.product.update({
      where: { id },
      data,
    });
  }

  async importCsv(tenantId: string, filePath: string) {
  const jobId = `${tenantId}-${Date.now()}`;

  await this.csvQueue.add(
    'import',
    {
      filePath,
      tenantId,
      jobId,
    },
    {
      jobId, // <-- this line tells BullMQ to actually use our custom ID
    },
  );

  return { jobId, message: 'Import started. Check status with jobId.' };
}

  async getImportStatus(tenantId: string, isSuperAdmin: boolean, jobId: string) {
    const job = await this.csvQueue.getJob(jobId);
    if (!job) return { status: 'not found' };

    if (!isSuperAdmin && job.data?.tenantId !== tenantId) {
      return { status: 'not found' };
    }

    const state = await job.getState();
    const progress = job.progress;

    return { jobId, status: state, progress };
  }
}