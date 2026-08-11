// One-time additive migration for Section 3.1: branch-scoped Journal
// Entries + Income Statement for MANAGER. Adds a nullable branchId to
// journal_entries - not every entry has one (cheques, recurring
// transactions, manual corrections are genuinely tenant-wide), so this is
// populated only where the originating record already carries a branch.
// Run with: npx ts-node scripts/migrate-journal-entry-branch.ts
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  console.log('Adding journal_entries.branchId...');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE journal_entries ADD COLUMN IF NOT EXISTS "branchId" TEXT;
  `);

  console.log('Adding FK constraint...');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_branchId_fkey
    FOREIGN KEY ("branchId") REFERENCES branches(id) ON DELETE SET NULL ON UPDATE CASCADE;
  `);

  console.log('Adding index...');
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_journal_entries_branch ON journal_entries ("branchId");
  `);

  console.log('Done.');
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
