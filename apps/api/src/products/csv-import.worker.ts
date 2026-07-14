import { Worker, Job } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import csv = require('csv-parser');

const prisma = new PrismaClient();

export function createCsvImportWorker(redisUrl: string) {
  const connection = {
    url: redisUrl,
  };

  const worker = new Worker(
    'csv-import',
    async (job: Job) => {
      const { filePath, tenantId, jobId } = job.data;

      let processedCount = 0;
      let errorCount = 0;
      const batchSize = 500;
      let batch: any[] = [];

      const processBatch = async () => {
        if (batch.length === 0) return;
        try {
          await prisma.product.createMany({
            data: batch.map((row) => ({
              tenantId,
              name: row.name || row.Name || row.NAME || '',
              sku: row.sku || row.SKU || null,
              barcode: row.barcode || row.Barcode || null,
              unitPrice: parseFloat(row.price || row.Price || '0') || 0,
              category: row.category || row.Category || null,
            })),
            skipDuplicates: true,
          });
          processedCount += batch.length;
        } catch (error) {
          errorCount += batch.length;
        }
        batch = [];
        await job.updateProgress(processedCount);
      };

      await new Promise<void>((resolve, reject) => {
        fs.createReadStream(filePath)
          .pipe(csv())
          .on('data', async (row) => {
            batch.push(row);
            if (batch.length >= batchSize) {
              await processBatch();
            }
          })
          .on('end', async () => {
            await processBatch();
            if (fs.existsSync(filePath)) {
              fs.unlinkSync(filePath);
            }
            resolve();
          })
          .on('error', reject);
      });

      return { processedCount, errorCount };
    },
    { connection },
  );

  return worker;
}