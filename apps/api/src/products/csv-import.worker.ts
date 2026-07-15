import { Worker, Job } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import csv = require('csv-parser');

const prisma = new PrismaClient();

export function createCsvImportWorker(redisUrl: string) {
  const connection = { url: redisUrl };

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
    { connection, concurrency: 1 },
  );

  return worker;
}