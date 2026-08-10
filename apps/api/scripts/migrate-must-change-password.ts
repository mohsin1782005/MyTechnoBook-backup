// One-time additive migration for Section 2.3: forced password change on
// first login for staff created via the manual-credential (generated
// Staff ID) path. Run with: npx ts-node scripts/migrate-must-change-password.ts
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  console.log('Adding users.mustChangePassword...');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
  `);
  console.log('Done.');
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
