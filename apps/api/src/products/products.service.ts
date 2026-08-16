import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { Queue } from 'bullmq';
import { boundedRedisRetryStrategy } from '../common/redis-connection.constants';

// Single source of truth for the product list page size. The frontend never hardcodes
// this - it omits `pageSize` and reads back whatever the API used from the response.
const DEFAULT_PAGE_SIZE = Number(process.env.PRODUCTS_DEFAULT_PAGE_SIZE) || 50;
const MAX_PAGE_SIZE = 100;

@Injectable()
export class ProductsService {
  private csvQueue: Queue;

  constructor(
    private prisma: PrismaService,
    private inventoryService: InventoryService,
    private auditLogService: AuditLogService,
  ) {
    this.csvQueue = new Queue('csv-import', {
      connection: {
        url: process.env.REDIS_URL,
        retryStrategy: boundedRedisRetryStrategy,
      },
    });
    // Bug fix: unlike csv-import.worker.ts's Worker, this Queue had no
    // 'error' listener at all. Node's EventEmitter throws (crashing the
    // whole process, not just this feature) when an 'error' event fires
    // with zero listeners attached - and the Queue's underlying Redis
    // connection emits exactly that on a connection close, DNS failure, or
    // Upstash quota rejection, independent of any in-flight request. This
    // is purely defensive: log and move on, same "CSV import degrades, the
    // rest of the app doesn't" goal as the ServiceUnavailableException
    // wrapping below.
    this.csvQueue.on('error', (err: Error) => {
      console.error(
        '[csv-import queue] Redis connection error:',
        err?.message ?? err,
      );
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
    // Bug found live (2026-08-15): this select was missing isActive, so the
    // POS cart-panel's client-side tax preview (which checks
    // line.product.taxRate?.isActive before applying the rate) always saw
    // `undefined` here and silently treated every taxed product as
    // untaxed, computing $0.00 regardless of the real rate - the server-
    // side authoritative calculation in createOrder was never affected (it
    // fetches products with a full `include: { taxRate: true }`, not this
    // trimmed select), so real sales/receipts were always correct; only
    // this pre-sale estimate was wrong. Matches the select shape
    // getProductById/updateProduct already use elsewhere in this file.
    const taxRateSelect = { taxRate: { select: { id: true, name: true, rate: true, isActive: true } } };

    if (barcode) {
      return this.prisma.product.findFirst({
        where: { tenantId, barcode, isActive: true },
        include: taxRateSelect,
      });
    }

    const safePageSize = Math.min(Math.max(pageSize, 1), MAX_PAGE_SIZE);
    const safePage = Math.max(page, 1);

    // isActive:true only - a product that couldn't be hard-deleted (see deleteProduct)
    // because past orders reference it falls back to isActive:false and simply drops out
    // of every list here, same as a real delete would from the user's point of view. No
    // "show inactive" toggle exists deliberately - deactivation is never a manual action
    // in this UI anymore, only an automatic fallback when a real delete is blocked.
    // Barcode-scanner quick win: a scanned barcode gets typed into the same
    // free-text search box as a name search, so `search` needs to match
    // barcode/sku too, not just name - previously a scan would silently
    // never match anything since the barcode rarely appears in the name.
    const where = {
      tenantId,
      isActive: true,
      ...(search && {
        OR: [
          { name: { contains: search, mode: 'insensitive' as const } },
          { sku: { contains: search, mode: 'insensitive' as const } },
          { barcode: { contains: search, mode: 'insensitive' as const } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: taxRateSelect,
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
      const stockByProduct = new Map(
        stockRows.map((r) => [r.productId, r.quantity]),
      );
      return {
        data: data.map((p) => ({
          ...p,
          stockQuantity: stockByProduct.get(p.id) ?? 0,
        })),
        total,
        page: safePage,
        pageSize: safePageSize,
      };
    }

    return { data, total, page: safePage, pageSize: safePageSize };
  }

  // Single-product creation - CSV import handles bulk onboarding, this covers the
  // common "add one new SKU" case without building a whole CSV for it. No sku/barcode
  // uniqueness check: the schema has no unique constraint on either (unlike the
  // tenant-scoped uniqueness CSV import doesn't enforce either), so this matches
  // existing behavior rather than introducing a new rule.
  //
  // Optional branchId/quantity: a product created here with no stock is created but
  // unsellable (BranchInventory starts empty, same as always) - if both are given, this
  // reuses InventoryService.adjustStock() (the same upsert-BranchInventory +
  // log-InventoryMovement logic the Inventory by Branch screen's manual adjustment modal
  // already uses) so the product is immediately sellable at that branch, movement type
  // ADJUSTMENT since there's no more specific "initial stock" type in the schema.
  async createProduct(
    tenantId: string,
    data: {
      name: string;
      sku?: string;
      barcode?: string;
      unitPrice?: number;
      costPrice?: number;
      category?: string;
      branchId?: string;
      quantity?: number;
      taxRateId?: string;
    },
    createdBy: string,
  ) {
    if (!data.name?.trim()) {
      throw new BadRequestException('Name is required');
    }
    if (data.quantity && data.quantity > 0 && !data.branchId) {
      throw new BadRequestException(
        'Choose a branch to stock the initial quantity at',
      );
    }
    // UI-CRIT-06: a manually-entered starting cost. Once purchase orders start
    // arriving for this product, receivePurchaseOrder's weighted-average
    // calculation takes over from whatever's set here.
    if (data.costPrice !== undefined && data.costPrice < 0) {
      throw new BadRequestException('costPrice cannot be negative');
    }
    if (data.taxRateId) {
      await this.assertTaxRateBelongsToTenant(tenantId, data.taxRateId);
    }

    const product = await this.prisma.product.create({
      data: {
        tenantId,
        name: data.name.trim(),
        sku: data.sku?.trim() || undefined,
        barcode: data.barcode?.trim() || undefined,
        unitPrice: data.unitPrice ?? 0,
        costPrice: data.costPrice ?? 0,
        category: data.category?.trim() || undefined,
        taxRateId: data.taxRateId || undefined,
      },
    });

    if (data.branchId && data.quantity && data.quantity > 0) {
      await this.inventoryService.adjustStock(
        tenantId,
        data.branchId,
        product.id,
        data.quantity,
        'ADJUSTMENT',
        createdBy,
      );
    }

    return product;
  }

  // Real, permanent delete - not the deactivate/reactivate toggle this used to be. A
  // product with no history (never ordered, never stocked, never on a transfer/PO/
  // quotation/return/batch/serial/promotion) has nothing pointing at it via a foreign
  // key, so the delete succeeds outright and the row is gone.
  //
  // Every one of those relations is a plain FK with no onDelete: Cascade (schema.prisma
  // - only child-of-parent relations like OrderItem->Order cascade; OrderItem->Product
  // does not), so Postgres rejects the delete with a foreign-key-violation (P2003) the
  // moment any historical record references this product. That's the one case a real
  // delete would corrupt past data (an old order whose line item points at a product
  // that no longer exists), so it falls back to the same isActive:false soft-delete the
  // rest of this codebase uses for staff/customers/gift cards - nothing referencing the
  // product breaks, and it disappears from every isActive:true-filtered view (Catalog,
  // POS search) exactly as if it had been deleted.
  async deleteProduct(tenantId: string, id: string, deletedBy: string) {
    const product = await this.getProductById(tenantId, id);

    // Audit-trail expansion (Tier 2/3 #2): one action either way (real
    // delete or the isActive:false fallback), since both outcomes mean
    // the same thing from the catalog's perspective - the product is gone
    // from every normal view. The outcome itself is recorded in newData
    // so it's still distinguishable on the audit log.
    try {
      await this.prisma.product.delete({ where: { id } });
      await this.auditLogService.log({
        tenantId,
        userId: deletedBy,
        action: 'PRODUCT_DELETED',
        tableName: 'products',
        recordId: id,
        newData: { name: product.name, outcome: 'hard_deleted' },
      });
      return { deleted: true, name: product.name };
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2003'
      ) {
        await this.prisma.product.update({
          where: { id },
          data: { isActive: false },
        });
        await this.auditLogService.log({
          tenantId,
          userId: deletedBy,
          action: 'PRODUCT_DELETED',
          tableName: 'products',
          recordId: id,
          newData: { name: product.name, outcome: 'deactivated' },
        });
        return { deleted: false, name: product.name };
      }
      throw err;
    }
  }

  // Loops rather than a single deleteMany: a batch DELETE ... WHERE id IN (...) is one
  // statement, so Postgres would roll back the *entire* batch the moment any one product
  // hits the FK-violation case above - one product with order history would silently
  // block every other product in the selection from being deleted. Looping keeps each
  // product's outcome (deleted vs. fell back to deactivated) independent of the others.
  async bulkDeleteProducts(tenantId: string, productIds: string[], deletedBy: string) {
    if (!productIds?.length) {
      throw new BadRequestException('No products selected');
    }

    let deletedCount = 0;
    let deactivatedCount = 0;

    for (const id of productIds) {
      try {
        const result = await this.deleteProduct(tenantId, id, deletedBy);
        if (result.deleted) deletedCount++;
        else deactivatedCount++;
      } catch (err) {
        // Not found / belongs to another tenant - skip silently, same as
        // updateMany's where-clause used to (never a leak of another tenant's data).
        if (!(err instanceof NotFoundException)) throw err;
      }
    }

    return { deletedCount, deactivatedCount };
  }

  async getProductById(tenantId: string, id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, tenantId },
      include: { taxRate: { select: { id: true, name: true, rate: true, isActive: true } } },
    });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return product;
  }

  // Tax build (Tier 1): shared by createProduct/updateProduct - a taxRateId
  // must belong to the caller's own tenant (never trust an id from the
  // request alone) and Prisma's FK constraint would reject a bogus one
  // anyway, but that surfaces as an opaque P2003 rather than a clear 400.
  private async assertTaxRateBelongsToTenant(tenantId: string, taxRateId: string) {
    const rate = await this.prisma.taxRate.findFirst({ where: { id: taxRateId, tenantId } });
    if (!rate) {
      throw new BadRequestException('Tax rate not found');
    }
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
        COALESCE(s.serials, '[]'::json) AS "serials",
        tr.name AS "taxRateName",
        tr.rate AS "taxRatePct",
        tr."isActive" AS "taxRateActive"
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
      LEFT JOIN tax_rates tr ON tr.id = p."taxRateId"
      WHERE p.id = ${id} AND p."tenantId" = ${tenantId}
    `;

    if (rows.length === 0) {
      throw new NotFoundException('Product not found');
    }

    // Tax build (Tier 1): p.* above already brought back taxRateId as a
    // plain column - taxRateName/taxRatePct are the only new fields this
    // join adds, pulled off the row and reshaped into a nested `taxRate`
    // object so the frontend gets the same {id,name,rate} shape
    // getProductById's Prisma include already returns, not two different
    // shapes for the same relation depending on which endpoint was called.
    const { unitsOfMeasure, batches, serials, taxRateName, taxRatePct, taxRateActive, ...product } = rows[0];
    return {
      product: {
        ...product,
        taxRate: product.taxRateId
          ? { id: product.taxRateId, name: taxRateName, rate: taxRatePct, isActive: taxRateActive }
          : null,
      },
      unitsOfMeasure,
      batches,
      serials,
    };
  }

  async updateProduct(
    tenantId: string,
    id: string,
    data: {
      name?: string;
      sku?: string;
      barcode?: string;
      unitPrice?: number;
      costPrice?: number;
      category?: string;
      isActive?: boolean;
      // Tax build (Tier 1): null clears the assignment (back to untaxed),
      // undefined leaves it untouched - the usual tri-state PATCH
      // convention this codebase already uses elsewhere (e.g. Promotion's
      // productId).
      taxRateId?: string | null;
    },
  ) {
    await this.getProductById(tenantId, id);
    if (data.costPrice !== undefined && data.costPrice < 0) {
      throw new BadRequestException('costPrice cannot be negative');
    }
    if (data.taxRateId) {
      await this.assertTaxRateBelongsToTenant(tenantId, data.taxRateId);
    }

    return this.prisma.product.update({
      where: { id },
      data,
      include: { taxRate: { select: { id: true, name: true, rate: true, isActive: true } } },
    });
  }

  // branchId/createdBy are both optional and only meaningful together: if a branch is
  // chosen, the CSV can carry an opening-stock "quantity" column and every row's stock
  // gets logged as an InventoryMovement attributed to createdBy (the admin running the
  // import). Omitting branchId keeps this byte-identical to the original catalog-only
  // import - the worker never touches BranchInventory at all in that case.
  async importCsv(
    tenantId: string,
    filePath: string,
    branchId?: string,
    createdBy?: string,
  ) {
    if (branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: branchId, tenantId },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found for this business');
      }
    }

    const jobId = `${tenantId}-${Date.now()}`;

    // Bug fix: Redis being unreachable/quota-exceeded here used to surface
    // as a raw 500 (or, before the queue-level 'error' listener above,
    // could crash the whole process) - a clear, expected 503 instead, so
    // the rest of the app (login, POS, everything else) is visibly
    // unaffected by this one feature's dependency being down.
    try {
      await this.csvQueue.add(
        'import',
        {
          filePath,
          tenantId,
          jobId,
          branchId,
          createdBy,
        },
        {
          jobId, // <-- this line tells BullMQ to actually use our custom ID
        },
      );
    } catch {
      throw new ServiceUnavailableException(
        'CSV import is temporarily unavailable, please try again shortly.',
      );
    }

    return { jobId, message: 'Import started. Check status with jobId.' };
  }

  async getImportStatus(
    tenantId: string,
    isSuperAdmin: boolean,
    jobId: string,
  ) {
    let job;
    try {
      job = await this.csvQueue.getJob(jobId);
    } catch {
      throw new ServiceUnavailableException(
        'CSV import status is temporarily unavailable, please try again shortly.',
      );
    }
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
