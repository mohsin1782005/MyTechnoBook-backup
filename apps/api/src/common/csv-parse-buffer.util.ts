import csv = require('csv-parser');
import { Readable } from 'stream';

// Tier 4 #3: Customers/Suppliers bulk import shares this instead of each
// duplicating its own CSV-parsing setup. Deliberately NOT the
// csv-import.worker.ts pattern (BullMQ job + disk file + streamed batches) -
// that exists because a product catalog can be 9,924+ rows and needs to
// survive without blocking the request. A business's customer/supplier list
// migrating in from Gofrugal/NetTrade is realistically in the hundreds to
// low thousands, so this parses an in-memory upload (multer memoryStorage,
// never touches disk) and returns synchronously within one request -
// simpler, and there's no per-job status to poll for a file this size.
// importMaxRows in the caller is the backstop if that assumption is wrong
// for a given tenant.
export function parseCsvBuffer(
  buffer: Buffer,
): Promise<Record<string, string>[]> {
  return new Promise((resolve, reject) => {
    const rows: Record<string, string>[] = [];
    Readable.from(buffer)
      .pipe(csv())
      .on('data', (row: Record<string, string>) => rows.push(row))
      .on('end', () => resolve(rows))
      .on('error', reject);
  });
}
