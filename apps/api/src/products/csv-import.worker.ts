import { Worker, Job } from 'bullmq';
import { Prisma, PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import csv = require('csv-parser');
import {
  boundedRedisRetryStrategy,
  STALLED_INTERVAL_MS,
  QUOTA_EXCEEDED_PATTERN,
  QUOTA_EXCEEDED_COOLDOWN_MS,
} from '../common/redis-connection.constants';

// The screen's own documented column name is "price", but "unitPrice" - the actual
// Prisma/API field name used everywhere else a product's price appears (Add Product's
// payload, PATCH /products/:id, the Product interface) - is an easy, common mistake to
// make, and silently defaulted to 0 with no error. Accepting both avoids that trap
// rather than requiring the exact documented header.
function parseRowPrice(row: Record<string, string>): number {
  const raw = row.price ?? row.Price ?? row.unitPrice ?? row.UnitPrice ?? '0';
  return parseFloat(raw) || 0;
}

// Tier 4 #2: without this, every CSV-imported product silently got
// costPrice's schema default of 0 - correct-looking catalog, wrong margin
// on every sale until the product happened to go through a PO receive
// (the only other thing that ever touches costPrice). Same
// accept-both-header-styles trap-avoidance as parseRowPrice above, plus
// costPrice/CostPrice since that's the actual Prisma field name.
function parseRowCost(row: Record<string, string>): number {
  const raw = row.cost ?? row.Cost ?? row.costPrice ?? row.CostPrice ?? '0';
  return parseFloat(raw) || 0;
}

// Bug fix (production "max clients reached in session mode - pool_size: 15"
// from Supabase): this worker previously did `new PrismaClient()` at module
// scope, opening a second, independent connection pool alongside the
// NestJS-DI-managed PrismaService - both against the same pooler URL, both
// counting against Supabase's hard-capped session-mode pool_size. Since
// start:prod runs this worker in the same process as the rest of the app
// (not a separate deployment), it can and now does just reuse the one
// PrismaService instance main.ts already resolves at bootstrap - no new
// pool, no DI graph needed here since it's passed in directly.
export function createCsvImportWorker(redisUrl: string, prisma: PrismaClient) {
  const connection = {
    url: redisUrl,
    retryStrategy: boundedRedisRetryStrategy,
  };

  const worker = new Worker(
    'csv-import',
    async (job: Job) => {
      const { filePath, tenantId, branchId, createdBy } = job.data;

      let processedCount = 0;
      // Bug fix (found in manual browser testing of the Tier 4 multi-branch
      // fix): a duplicate-SKU row that successfully seeded an *existing*
      // product's branch stock (the P2002 catch below) used to be counted
      // into this same processedCount as if it were a brand-new product row
      // - the raw total was correct, but a run that's 100% duplicate-SKU
      // stock-seeding (the normal case when re-running to seed a second
      // branch) looked identical on the summary screen to "0 new products,
      // nothing happened", even though real stock changes landed. Tracked
      // separately now so the UI can say what actually happened instead of
      // folding two different outcomes into one number.
      let stockUpdatedCount = 0;
      let errorCount = 0;
      const batchSize = 300;
      let batch: any[] = [];

      return new Promise<{
        processedCount: number;
        stockUpdatedCount: number;
        errorCount: number;
      }>((resolve, reject) => {
          const stream = fs.createReadStream(filePath).pipe(csv());

          // No branchId chosen for this import - identical to the original bulk path,
          // one createMany() per batch. This is the common case (a full catalog import
          // with no opening-stock column) and it's the only path that was ever verified
          // against a real 9,924-row file, so it's left completely untouched rather than
          // risking that performance for imports that don't need stock seeding at all.
          const processBatchWithoutStock = async (currentBatch: any[]) => {
            try {
              await prisma.product.createMany({
                data: currentBatch.map((row) => ({
                  tenantId,
                  name: row.name || row.Name || row.NAME || '',
                  sku: row.sku || row.SKU || null,
                  barcode: row.barcode || row.Barcode || null,
                  unitPrice: parseRowPrice(row),
                  costPrice: parseRowCost(row),
                  category: row.category || row.Category || null,
                })),
                skipDuplicates: true,
              });
              processedCount += currentBatch.length;
            } catch (error) {
              errorCount += currentBatch.length;
            }
          };

          // branchId given - opening stock is being seeded too. createMany() can't be
          // used here: it doesn't return the created rows' ids (no way to know which
          // BranchInventory row belongs to which CSV row afterward), and a bad quantity
          // on one row shouldn't sink the other 299 in its batch the way createMany's
          // all-or-nothing failure would. So this path creates products one at a time -
          // slower than the bulk path above, but only when a business opts into seeding
          // stock during import.
          const processBatchWithStock = async (currentBatch: any[]) => {
            for (const row of currentBatch) {
              const rawQuantity = row.quantity ?? row.Quantity ?? row.QUANTITY;
              let quantity = 0;
              // Column absent from this row (or the whole file) and a blank cell are
              // both treated as "no stock for this row" - only a value that's actually
              // present and doesn't parse to a valid non-negative whole number fails
              // the row outright.
              if (
                rawQuantity !== undefined &&
                String(rawQuantity).trim() !== ''
              ) {
                const parsed = Number(rawQuantity);
                if (!Number.isInteger(parsed) || parsed < 0) {
                  errorCount += 1;
                  continue;
                }
                quantity = parsed;
              }

              // Extracted so both the "brand-new product" path below and the
              // "product already existed, re-run against another branch" path
              // in the P2002 catch can seed the same branch's stock the same
              // way, instead of duplicating this transaction twice.
              const seedBranchStock = async (productId: string) => {
                await prisma.$transaction(async (tx) => {
                  const existing = await tx.branchInventory.findUnique({
                    where: {
                      branchId_productId: { branchId, productId },
                    },
                  });
                  if (existing) {
                    await tx.branchInventory.update({
                      where: {
                        branchId_productId: { branchId, productId },
                      },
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
                      movementType: 'ADJUSTMENT',
                      quantity,
                      createdBy,
                    },
                  });
                });
              };

              try {
                const product = await prisma.product.create({
                  data: {
                    tenantId,
                    name: row.name || row.Name || row.NAME || '',
                    sku: row.sku || row.SKU || null,
                    barcode: row.barcode || row.Barcode || null,
                    unitPrice: parseRowPrice(row),
                    costPrice: parseRowCost(row),
                    category: row.category || row.Category || null,
                  },
                });

                // Same upsert-BranchInventory + log-InventoryMovement logic as
                // InventoryService.adjustStock() (movement type ADJUSTMENT, same as
                // the manual "Add Product" quantity field) - inlined because this
                // worker runs its own PrismaClient outside Nest's DI graph, so the
                // injectable service isn't reachable from here.
                if (quantity > 0) {
                  await seedBranchStock(product.id);
                }

                processedCount += 1;
              } catch (error) {
                // Tier 4 #1 fix: this used to be a bare `continue` - correct the
                // first time a business imports their catalog (this branch's stock
                // was already seeded when the product was first created), but wrong
                // every time after: re-running the *same* file with a *different*
                // branchId to seed a second branch's stock hit this exact case for
                // every single row (SKU already exists for this tenant) and silently
                // seeded nothing for that branch - a 10-branch business had no way to
                // bulk-seed branches 2 through 10 at all. Now: a duplicate SKU still
                // never creates or overwrites the product itself (that part is
                // unchanged), but if this row carries a quantity, it looks the
                // existing product up by its tenant-scoped SKU and seeds *this*
                // branch's stock for it, same as if the product were brand new.
                if (
                  error instanceof Prisma.PrismaClientKnownRequestError &&
                  error.code === 'P2002'
                ) {
                  const sku = row.sku || row.SKU || null;
                  if (quantity > 0 && sku) {
                    const existingProduct = await prisma.product.findFirst({
                      where: { tenantId, sku },
                    });
                    if (existingProduct) {
                      try {
                        await seedBranchStock(existingProduct.id);
                        stockUpdatedCount += 1;
                      } catch {
                        errorCount += 1;
                      }
                    }
                    // No matching product found (shouldn't happen - P2002 on the
                    // sku unique constraint means one exists - but if the lookup
                    // somehow misses, fall through to the same silent skip as
                    // before rather than erroring a row that isn't actually wrong).
                  }
                  continue;
                }
                errorCount += 1;
              }
            }
          };

          const processBatch = async () => {
            if (batch.length === 0) return;
            const currentBatch = batch;
            batch = [];
            if (branchId) {
              await processBatchWithStock(currentBatch);
            } else {
              await processBatchWithoutStock(currentBatch);
            }
            // Both counts, not just processedCount - a batch that's 100%
            // duplicate-SKU stock seeding would otherwise report 0 progress
            // the entire way through even while genuinely working.
            await job.updateProgress(processedCount + stockUpdatedCount);
          };

          stream.on('data', (row) => {
            batch.push(row);
            if (batch.length >= batchSize) {
              stream.pause();
              processBatch().then(() => stream.resume());
            }
          });

          stream.on('end', async () => {
            await processBatch();
            if (fs.existsSync(filePath)) {
              fs.unlinkSync(filePath);
            }
            resolve({ processedCount, stockUpdatedCount, errorCount });
          });

          stream.on('error', reject);
        },
      );
    },
    { connection, concurrency: 1, stalledInterval: STALLED_INTERVAL_MS },
  );

  // BullMQ has no built-in backoff for a Redis-level "quota exceeded" rejection (it's not
  // a connection error, so boundedRedisRetryStrategy above never sees it) - without this,
  // the worker's fetch loop hammers Upstash again every ~400-500ms. pause()/resume() stops
  // the internal fetch and stalled-check loops for a cooldown instead.
  let isThrottled = false;
  worker.on('error', (err: any) => {
    if (isThrottled) return;
    if (!QUOTA_EXCEEDED_PATTERN.test(err?.message ?? '')) {
      // Bug fix: this used to fall through silently for anything other than
      // the quota-exceeded pattern - having a listener at all is what keeps
      // Node from crashing on an unlistened 'error' event, but a silent
      // listener still hides a real problem (a connection drop, DNS
      // failure, etc.) from the logs. Log it; the worker itself is
      // unaffected either way since BullMQ/ioredis already reconnect on
      // their own for anything boundedRedisRetryStrategy covers.
      console.error('[csv-import worker] Redis error:', err?.message ?? err);
      return;
    }
    isThrottled = true;
    console.error(
      `[csv-import worker] Upstash quota exceeded - pausing for ${QUOTA_EXCEEDED_COOLDOWN_MS}ms to stop the retry storm`,
    );
    worker.pause().finally(() => {
      setTimeout(() => {
        isThrottled = false;
        worker.resume();
        console.log(
          '[csv-import worker] resuming after quota-exceeded cooldown',
        );
      }, QUOTA_EXCEEDED_COOLDOWN_MS);
    });
  });

  return worker;
}
