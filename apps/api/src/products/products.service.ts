import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Queue } from 'bullmq';
import { boundedRedisRetryStrategy } from '../common/redis-connection.constants';

// Single source of truth for the product list page size. The frontend never hardcodes
// this - it omits `pageSize` and reads back whatever the API used from the response.
const DEFAULT_PAGE_SIZE = Number(process.env.PRODUCTS_DEFAULT_PAGE_SIZE) || 50;
const MAX_PAGE_SIZE = 100;

@Injectable()
export class ProductsService {
  private csvQueue: Queue;

  constructor(private prisma: PrismaService) {
    this.csvQueue = new Queue('csv-import', {
      connection: { url: process.env.REDIS_URL, retryStrategy: boundedRedisRetryStrategy },
    });
  }

  async searchProducts(
    tenantId: string,
    search?: string,
    barcode?: string,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
    branchId?: string,
  ) {
    if (barcode) {
      return this.prisma.product.findFirst({
        where: { tenantId, barcode, isActive: true },
      });
    }

    const safePageSize = Math.min(Math.max(pageSize, 1), MAX_PAGE_SIZE);
    const safePage = Math.max(page, 1);

    const where = {
      tenantId,
      isActive: true,
      ...(search && {
        name: { contains: search, mode: 'insensitive' as const },
      }),
    };

    const [data, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: { name: 'asc' },
        skip: (safePage - 1) * safePageSize,
        take: safePageSize,
      }),
      this.prisma.product.count({ where }),
    ]);

    // Only attached when a caller (POS checkout) asks for a specific branch's stock -
    // other callers (Product Catalog, Cross-Branch Lookup) are untouched and don't
    // pay for the extra query.
    if (branchId && data.length > 0) {
      const stockRows = await this.prisma.branchInventory.findMany({
        where: { branchId, productId: { in: data.map((p) => p.id) } },
      });
      const stockByProduct = new Map(stockRows.map((r) => [r.productId, r.quantity]));
      return {
        data: data.map((p) => ({ ...p, stockQuantity: stockByProduct.get(p.id) ?? 0 })),
        total,
        page: safePage,
        pageSize: safePageSize,
      };
    }

    return { data, total, page: safePage, pageSize: safePageSize };
  }

  async getProductById(tenantId: string, id: string) {
    const product = await this.prisma.product.findFirst({ where: { id, tenantId } });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return product;
  }

  // Single-round-trip bundle for the Product Detail screen: one SQL statement using
  // LATERAL subqueries instead of Prisma's default include (which issues one query per
  // relation). Mirrors the filtering/ordering of the 4 separate endpoints it replaces.
  async getProductBundle(tenantId: string, id: string) {
    const rows = await this.prisma.$queryRaw<
      Array<{
        [key: string]: any;
        unitsOfMeasure: any;
        batches: any;
        serials: any;
      }>
    >`
      SELECT
        p.*,
        COALESCE(u.units, '[]'::json) AS "unitsOfMeasure",
        COALESCE(b.batches, '[]'::json) AS "batches",
        COALESCE(s.serials, '[]'::json) AS "serials"
      FROM products p
      LEFT JOIN LATERAL (
        SELECT json_agg(uom.* ORDER BY uom."isBaseUnit" DESC) AS units
        FROM units_of_measure uom
        WHERE uom."productId" = p.id
      ) u ON true
      LEFT JOIN LATERAL (
        SELECT json_agg(pb.* ORDER BY pb."expiryDate" ASC) AS batches
        FROM product_batches pb
        WHERE pb."productId" = p.id
      ) b ON true
      LEFT JOIN LATERAL (
        SELECT json_agg(ps.* ORDER BY ps."createdAt" DESC) AS serials
        FROM product_serials ps
        WHERE ps."productId" = p.id
      ) s ON true
      WHERE p.id = ${id} AND p."tenantId" = ${tenantId}
    `;

    if (rows.length === 0) {
      throw new NotFoundException('Product not found');
    }

    const { unitsOfMeasure, batches, serials, ...product } = rows[0];
    return { product, unitsOfMeasure, batches, serials };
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

    // Additive fields only - existing consumers (scripts/test-products-and-promotions-e2e.ts)
    // only check `status`, so this doesn't change anything they rely on. The worker's
    // {processedCount, errorCount} return value was never surfaced before; without it the
    // frontend has no way to tell "1000 rows imported cleanly" from "1000 imported, 40 failed".
    return {
      jobId,
      status: state,
      progress,
      result: state === 'completed' ? job.returnvalue : undefined,
      failedReason: state === 'failed' ? job.failedReason : undefined,
    };
  }
}