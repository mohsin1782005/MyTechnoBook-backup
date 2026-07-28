import { Worker, Job } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import csv = require('csv-parser');
import {
  boundedRedisRetryStrategy,
  STALLED_INTERVAL_MS,
  QUOTA_EXCEEDED_PATTERN,
  QUOTA_EXCEEDED_COOLDOWN_MS,
} from '../common/redis-connection.constants';

const prisma = new PrismaClient();

export function createCsvImportWorker(redisUrl: string) {
  const connection = { url: redisUrl, retryStrategy: boundedRedisRetryStrategy };

  const worker = new Worker(
    'csv-import',
    async (job: Job) => {
      const { filePath, tenantId } = job.data;

      let processedCount = 0;
      let errorCount = 0;
      const batchSize = 300;
      let batch: any[] = [];

      return new Promise<{ processedCount: number; errorCount: number }>(
        (resolve, reject) => {
          const stream = fs.createReadStream(filePath).pipe(csv());

          const processBatch = async () => {
            if (batch.length === 0) return;
            const currentBatch = batch;
            batch = [];
            try {
              await prisma.product.createMany({
                data: currentBatch.map((row) => ({
                  tenantId,
                  name: row.name || row.Name || row.NAME || '',
                  sku: row.sku || row.SKU || null,
                  barcode: row.barcode || row.Barcode || null,
                  unitPrice: parseFloat(row.price || row.Price || '0') || 0,
                  category: row.category || row.Category || null,
                })),
                skipDuplicates: true,
              });
              processedCount += currentBatch.length;
            } catch (error) {
              errorCount += currentBatch.length;
            }
            await job.updateProgress(processedCount);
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
            resolve({ processedCount, errorCount });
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
    if (isThrottled || !QUOTA_EXCEEDED_PATTERN.test(err?.message ?? '')) {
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
        console.log('[csv-import worker] resuming after quota-exceeded cooldown');
      }, QUOTA_EXCEEDED_COOLDOWN_MS);
    });
  });

  return worker;
}