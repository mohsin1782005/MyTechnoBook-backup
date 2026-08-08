-- UI-CRIT-06 (cost price / gross margin / COGS tracking)
-- Paste into the Supabase SQL Editor manually (CLAUDE.md Rule 2 - `prisma migrate`
-- hangs from this machine's ISP). Additive only: adds one nullable-safe column with
-- a default, so it's backward-compatible with anything already running against this
-- database (including the live demo, if this is the same instance).
--
-- After running this against the target database, regenerate the Prisma Client
-- locally: stop the dev server, then `npx prisma generate` (Rule 8).

ALTER TABLE products ADD COLUMN IF NOT EXISTS "costPrice" DECIMAL(12,2) NOT NULL DEFAULT 0;
