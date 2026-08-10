// One-time additive migration for Section 2's Ex-Staff feature. Per
// CLAUDE.md's established workaround: raw DDL over the Supabase session
// pooler works fine from this machine (only `prisma migrate` hangs), so
// this is applied directly rather than hand-pasted into the SQL Editor.
// Run with: npx ts-node scripts/migrate-ex-staff.ts
//
// What this does and why:
// 1. Adds User.deletedAt (nullable) - presence means "Ex-Staff", separate
//    from isActive (Deactivate/Reactivate, untouched).
// 2. Swaps the plain unique index on email for a PARTIAL unique index
//    scoped to `WHERE "deletedAt" IS NULL`. This is the actual crux of
//    the whole feature: it lets a genuinely new hire be added with the
//    same email/name as a permanently-deleted Ex-Staff record (a brand
//    new, separate account, never merged/reactivated - exactly as
//    specified) without a database-level unique-constraint conflict,
//    while the deleted row's original email is preserved byte-for-byte
//    in the Ex-Staff view (no mangling needed). Supabase's own
//    auth.users table already uses this exact pattern
//    (users_email_partial_key ... WHERE is_sso_user = false), so this
//    isn't a novel technique for this database.
import { PrismaClient } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  console.log('Adding users.deletedAt...');
  await prisma.$executeRawUnsafe(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
  `);

  console.log('Swapping the email unique index for a deletedAt-scoped partial one...');
  // Prisma's @unique generated a real named CONSTRAINT (backed by an
  // index of the same name), not a bare index - DROP INDEX alone can't
  // remove it, confirmed by Postgres itself (error 2BP01) on the first
  // run of this script.
  await prisma.$executeRawUnsafe(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_key;`);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_active_key
    ON users (email) WHERE "deletedAt" IS NULL;
  `);

  console.log('Done.');
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
