# YourPOS — Project Context for Claude Code

## Project Overview

Building **YourPOS**, a multi-tenant SaaS Point-of-Sale + full Enterprise ERP system, as a freelance developer (Mohsin) on Upwork. Client: Dhanan Reddy, who owns the product and resells it to retail businesses on subscription ($2,000-2,500/year, Enterprise tier).

**First real business:** A hardware retail store in Bulawayo, Zimbabwe — 10 branches, ~60 tills, ~9,924 products.

**The core mandate:** This system must be a **complete replacement for Gofrugal + NetTrade** (a full multi-branch retail ERP the business currently uses) — not just a simple POS. Every feature Gofrugal offers must exist here, at minimum, often exceeded.

## Tech Stack

- **Backend:** NestJS + Prisma ORM (Prisma v6.19.3 — DO NOT upgrade to v7, it broke things)
- **Database:** Supabase (PostgreSQL)
- **Frontend:** Next.js 16 (App Router, TypeScript, Tailwind CSS v4, Turbopack) — built by Mohsin himself directly on `main` in `apps/web`, not the junior dev. Runs on **port 3001** (`npm run dev` in `apps/web`, dev script pinned via `-p 3001`) so it doesn't collide with the API on port 3000. CORS is enabled on the API (`app.enableCors()` in `apps/api/src/main.ts`, origin configurable via `FRONTEND_URL` env var, defaults to `http://localhost:3001`) since they're different origins to the browser.
- **Job Queue:** BullMQ + Upstash Redis (for CSV import only)
- **Auth:** Supabase Auth + JWT
- **Email:** Resend (sandbox mode currently — only delivers to the developer's own verified email until a real domain is set up in a future phase)
- **AI Dashboard:** Gemini API (planned, not yet built)
- **Hosting (planned, not yet deployed):** Railway (API) + Vercel (frontend) + Cloudflare (DNS/SSL)

## CRITICAL RULES — Never Violate These

1. **NEVER rewrite or refactor existing, working code.** Every new feature must be added as clean, isolated, additive code — new tables, new modules, new endpoints. This is an explicit, repeated client instruction.
2. **NEVER run `npx prisma migrate dev` without checking first** — this developer's Pakistan ISP blocks direct Postgres connections. Prisma migrations typically hang or timeout. The established workaround: generate the SQL yourself and have the developer paste it manually into the Supabase SQL Editor (web dashboard), then run `npx prisma generate` locally afterward to sync the Prisma Client.
3. **Stay on Prisma 6.19.3** — do not suggest or run the `prisma@latest` / `@prisma/client@latest` upgrade prompt that appears on every `prisma generate` call. This is intentional; Prisma 7 has breaking changes we've deliberately avoided.
4. **No offline mode** — explicitly and permanently excluded from current scope by the client's direct instruction. Do not build RxDB/IndexedDB sync logic.
5. **No live payment gateway integration** — Cash/Card/Bank are simple record-keeping payment method selections only. No Flutterwave, Paynow, Stripe, or any real money-moving integration exists or should be added without explicit new instruction.
6. **No feature-gating by subscription tier yet** — every feature is currently available to every tenant equally. Tier-based restrictions (Starter/Growth/Enterprise limits) are a deliberately deferred decision, not yet requested by the client.
7. **Multi-tenant isolation is sacred** — every tenant-owned table has a `tenantId` column. Every query must be scoped by tenant. Row Level Security (RLS) is enabled on all tables in Supabase.
8. **Prisma client regeneration requires stopping the dev server first** — `npx prisma generate` will fail with an `EPERM` file-lock error if `npm run start:dev` is still running in another terminal. Always stop the server (Ctrl+C), regenerate, then restart.

## Current Database Schema — 39 Tables, Fully Built

The complete Prisma schema is in `apps/api/prisma/schema.prisma`. It includes:

- **Core POS (10 tables):** tenants, users, branches, tills, products, branch_inventory, inventory_movements, orders, order_items, audit_logs
- **Customer & Credit:** customers, customer_ledger_entries (immutable running-balance ledger)
- **Multi-branch:** stock_transfers (PENDING → IN_TRANSIT → COMPLETED → CANCELLED workflow)
- **Sales tools:** quotations, quotation_items (zero inventory impact until converted to a real order)
- **Full Accounting Engine:** chart_of_accounts, journal_entries, journal_entry_lines (real double-entry bookkeeping — every entry's debits must equal its credits, enforced in application logic, not the database)
- **Purchasing:** suppliers, supplier_ledger_entries, purchase_orders, purchase_order_items
- **Retail extras:** cheques, promotions, product_batches, units_of_measure, returns, return_items, loyalty_accounts, loyalty_transactions, product_serials, gift_cards, gift_card_transactions
- **Advanced Accounting:** tax_rates, fixed_assets, fiscal_periods, bank_statement_entries, budgets, recurring_transactions

**All status/type/direction fields use real Prisma enums** (not plain strings) — e.g. `TransferStatus`, `QuotationStatus`, `ChequeStatus`, `LedgerDirection`, `AccountType`, etc. Check the schema file directly for the full enum list before writing any logic that touches these fields.

**`PaymentMethod` enum now includes `CREDIT`** (added alongside `CASH`/`CARD`/`BANK` when the Accounting Engine was built) — an order with `paymentMethod: CREDIT` requires a `customerId` and automatically writes a customer ledger entry + an Accounts Receivable journal entry in the same transaction.

**All `createdBy`/`issuedBy`/`initiatedBy`/`processedBy`/etc. fields are real foreign keys to `User`** — not plain strings. Always join/include the `User` relation when you need to know who performed an action.

## Milestone Status (Upwork Contract)

| # | Milestone | Status |
|---|---|---|
| 1 | Database Part 1 (original 10-table core) | ✅ Released, paid |
| 2 | Backend Part 1 (auth, admin, products, CSV import, inventory, orders) | ✅ Complete, released |
| 3 | Database & Backend Engine (39-table enterprise schema + all backend logic) | ✅ **Complete — all 20 of 20 planned backend services built, type-checked, and verified with both automated end-to-end test scripts AND a full manual Postman verification pass. Ready for Milestone 4.** |
| 4 | Frontend Integration (complete UI, all screens) | ⏳ **In progress — 3 of 32 screens built (Login, Product Catalog, Product Detail/Edit). See Milestone 4 section below.** |
| 5 | AI Dashboard & Advanced Reporting | Not started |
| 6 | Final Integration, Testing & Handover | Not started |

## What's Already Built and Tested (Phase 2 / Milestone 2)

Fully working, tested via Postman, do not rewrite:
- `POST /auth/register`, `POST /auth/login` — with JWT + tenant/role claims
- `TenantStatusGuard`, `RolesGuard`, `JwtAuthGuard` — global guards enforcing PENDING/SUSPENDED blocking and role-based access
- `POST /admin/tenants/:id/approve`, `/suspend` — with Resend email notification (sandbox mode)
- `POST /admin/tenants/:id/branches`, `POST /admin/branches/:id/tills`
- `GET /products` (name + barcode search), `POST /products/import` (CSV bulk import via BullMQ, tested with a real 9,924-row file)
- `GET/POST /inventory/*` — stock levels, manual adjustment, branch-to-branch transfer (the OLD simple version, not yet using the new `StockTransfer` table's PENDING/IN_TRANSIT workflow)
- `POST /orders`, `GET /orders`, `GET /orders/today` — atomic transaction-safe order creation with stock deduction

## What's Already Built and Tested — Milestone 3 Backend Logic (✅ DONE)

Fully built and tested end-to-end today, do not rewrite:

1. **Cross-branch stock lookup** — `GET /inventory/product/:productId/branches`. Read-only, shows quantity per branch (0 where no stock record exists) plus a total. No new tables.
2. **Quotations service** ([quotations module](apps/api/src/quotations)) — `POST /quotations` (create, DRAFT), `GET /quotations`, `GET /quotations/:id`, `POST /quotations/:id/convert` (re-checks stock at conversion time inside an atomic transaction, creates the real `Order`, marks the quotation `CONVERTED`).
3. **Stock transfers — full formal workflow** ([stock-transfers module](apps/api/src/stock-transfers)) — `POST /stock-transfers` (PENDING), `.../dispatch` (→ IN_TRANSIT, decrements source stock), `.../receive` (→ COMPLETED, increments destination stock), `.../cancel` (from PENDING or IN_TRANSIT, restores source stock if it was already deducted). The old simple `POST /inventory/transfer` in `inventory.service.ts` is left untouched and still live — not yet retired (client's call, pending decision).
4. **Customer credit ledger** ([customers module](apps/api/src/customers)) — `POST /customers` (create, with `creditLimit`, default 0), `POST /customers/:id/ledger/credit-sale` (DEBIT, rejects if it would exceed the credit limit), `POST /customers/:id/ledger/payment` (CREDIT), `GET /customers/:id/ledger` (immutable entries, each with its own stored `runningBalance` — never recalculated on read).
5. **Double-entry accounting engine** ([accounting module](apps/api/src/accounting)) — `AccountingService.createJournalEntry()` (validates debits = credits, resolves account codes, atomic, joinable to a caller's transaction), `seedChartOfAccounts()` (13 standard accounts, idempotent, auto-runs on `approveTenant()` for future tenants + one-time manual backfill via `POST /accounting/chart-of-accounts/seed` for existing tenants). Orders auto-post Dr Cash/Bank/Accounts Receivable → Cr Sales Revenue depending on `paymentMethod`; credit payments auto-post Dr Cash/Bank → Cr Accounts Receivable. `GET /accounting/trial-balance` for per-account balances. Stock transfers deliberately do **not** post journal entries (no cost/valuation data exists on `StockTransfer` — client's call).
6. **Suppliers, Purchase Orders & Supplier Ledger (Accounts Payable)** ([suppliers module](apps/api/src/suppliers), [purchase-orders module](apps/api/src/purchase-orders)) — `POST /suppliers` (create), `GET /suppliers`, `GET /suppliers/:id` (+ `currentBalance`). Purchase order lifecycle: `POST /purchase-orders` (DRAFT), `.../send` (→ SENT), `.../receive` (→ RECEIVED, atomically increments branch stock, logs `InventoryMovement` (`PURCHASE`), and writes the supplier ledger DEBIT + Dr Inventory(1030)/Cr Accounts Payable(2000) journal entry in the same transaction), `.../cancel` (DRAFT/SENT only, blocked once RECEIVED). `POST /suppliers/:id/ledger/payment` (CREDIT, posts Dr Accounts Payable/Cr Cash/Bank). `GET /suppliers/:id/ledger` (immutable, stored `runningBalance`).
7. **Returns & Refunds** ([returns module](apps/api/src/returns)) — `POST /returns` (create against a `COMPLETED` order, validates each item's quantity against that order's *remaining returnable quantity* — purchased minus already-returned-or-pending across all non-`REJECTED` returns for that order), `.../approve` (PENDING → APPROVED), `.../reject`, `.../complete` (APPROVED → COMPLETED, atomically: restocks `BranchInventory` at the order's branch, logs `InventoryMovement` (`RETURN`), marks each `ReturnItem.restocked = true`, posts Dr Sales Revenue(4000)/Cr Cash-Bank-AR journal entry reversing the original sale, and — if the original order was paid `CREDIT` — writes a `CustomerLedgerEntry` (`CREDIT`, via the new `recordCreditRefund()` in `customers.service.ts`) reducing what the customer owes). `GET /returns`, `GET /returns/:id`. Adds `RETURN` to `JournalReferenceType`. Verified with an automated end-to-end script ([scripts/test-returns-e2e.ts](apps/api/scripts/test-returns-e2e.ts) — run via `npx ts-node scripts/test-returns-e2e.ts` with the dev server running) that drives the real API and asserts on live DB state (stock, `InventoryMovement`, `JournalEntry`, `CustomerLedgerEntry`); 25/25 assertions passed, including partial returns, cross-checked remaining-quantity tracking, over-quantity rejection, and double-return rejection after full quantity is returned.

**Also fixed today (previous session):** Prisma interactive transactions were failing under load with `P2028` timeouts. Root cause was the Supabase connection string using PgBouncer **Transaction-pooling mode** (port 6543), which doesn't reliably hold a pinned connection across a multi-step `$transaction`. Switched `DATABASE_URL` to **Session-pooling mode** (same pooler host, port 5432, no `pgbouncer=true` param) and added explicit `{ maxWait: 10000, timeout: 20000 }` options (see [prisma-transaction.constants.ts](apps/api/src/common/prisma-transaction.constants.ts)) to all `$transaction()` call sites across the codebase. Apply this same options constant to any future multi-step transaction.
8. **Units of Measure** ([units-of-measure module](apps/api/src/units-of-measure)) — `POST /units-of-measure` (per product, `conversionToBase` e.g. 1 Carton = 24 Pieces, only one `isBaseUnit` allowed per product), `GET /units-of-measure?productId=`, `DELETE /units-of-measure/:id`. Standalone reference data, not yet wired into inventory/order quantity conversion. Verified via [scripts/test-units-of-measure-e2e.ts](apps/api/scripts/test-units-of-measure-e2e.ts), 8/8 assertions passed.
9. **Loyalty Points** ([loyalty module](apps/api/src/loyalty)) — `POST /loyalty/accounts` (create, one per customer), `GET /loyalty/accounts/:customerId` (+ `pointsBalance`), `.../history`, `POST /loyalty/accounts/:customerId/earn` (manual), `.../redeem` (rejects if insufficient balance). **Auto-earn hook added to `orders.service.ts`** (additive, same pattern as the `CREDIT`/accounting hooks): every order with a `customerId` earns 1 point per $10 of `totalAmount` (floored) in the same transaction, auto-creating the customer's loyalty account on their first purchase if they don't have one yet. Verified via [scripts/test-loyalty-e2e.ts](apps/api/scripts/test-loyalty-e2e.ts), 16/16 assertions passed including the auto-earn and auto-account-creation paths.
10. **Product Serial Numbers** ([product-serials module](apps/api/src/product-serials)) — `POST /product-serials` (register, `IN_STOCK`, unique per tenant), `GET /product-serials` (filter by product/branch/status), `.../sell` (→ `SOLD`, links `orderId`), `.../return` (→ `RETURNED`), `.../restock` (→ `IN_STOCK`, clears `orderId`, optional `branchId` to relocate — e.g. after inspection at a central depot; only allowed from `RETURNED`), `.../transfer` (moves `branchId` directly, stays `IN_STOCK` — no in-transit sub-state, since the schema has a single `branchId` field and no pending-destination column to model one). Standalone — not wired as mandatory into order creation (no per-product flag exists yet to know which products require serial tracking). Verified via [scripts/test-product-serials-e2e.ts](apps/api/scripts/test-product-serials-e2e.ts), 20/20 assertions passed.
11. **Batch/Expiry Tracking** ([product-batches module](apps/api/src/product-batches)) — `POST /product-batches` (`batchNumber`, `quantity`, `expiryDate`), `GET /product-batches` (filter by product/branch), `GET /product-batches/expiring-soon?days=` (default 30), `.../adjust` (delta, rejects going negative), `DELETE /product-batches/:id`. **`ProductBatch` has no cost field** — confirmed by re-reading the schema, not just a scoping choice — so this is quantity/expiry tracking only, standalone from order consumption (no FIFO/batch-costed COGS, consistent with the earlier Accounting Engine COGS-deferral decision). Verified via [scripts/test-product-batches-e2e.ts](apps/api/scripts/test-product-batches-e2e.ts), 13/13 assertions passed.
12. **Cheques** ([cheques module](apps/api/src/cheques)) — `POST /cheques` (`PENDING`, validates `customerId`/`supplierId` matches `relatedType`), `GET /cheques`, `.../clear` (→ `CLEARED`, reuses the existing `customers.service.ts`/`suppliers.service.ts` `recordPayment()` with `paymentMethod: 'BANK'` — same ledger + journal posting as a direct bank payment, just triggered by a cheque clearing), `.../bounce` (→ `BOUNCED`, no ledger/journal effect since nothing was posted until clearing). **Refactored `recordPayment()` on both `customers.service.ts` and `suppliers.service.ts`** to accept an optional `tx` (same backward-compatible pattern as `recordCreditSale`/`recordCreditRefund`), so cheque clearing and its ledger/journal write commit atomically. Verified via [scripts/test-cheques-e2e.ts](apps/api/scripts/test-cheques-e2e.ts), 21/21 assertions passed, covering both customer and supplier cheques, clearing, bouncing, and re-clear/re-bounce rejection.

13. **Promotions** ([promotions module](apps/api/src/promotions)) — `POST /promotions` (`BOGO`/`PERCENTAGE_DISCOUNT`/`FIXED_DISCOUNT`/`TIERED`, optional `productId` (null = applies to all products) and `minQuantity`; `discountValue` optional/defaults to 0 for `BOGO` only, since its discount is driven entirely by `minQuantity`), `GET /promotions` (`?activeOnly=true`), `.../deactivate`. `POST /promotions/calculate-discount` (`{productId, quantity, unitPrice}` → evaluates all currently-active, date-valid, quantity-eligible promotions, returns the single best discount — no stacking). Per the confirmed decision, **standalone only**: `orders.service.ts` is untouched; this is a preview/quote endpoint the frontend calls before checkout. `TIERED` is implemented identically to `PERCENTAGE_DISCOUNT` gated behind `minQuantity` (schema has no tier-breakpoint sub-table to do more). `FIXED_DISCOUNT` is capped at the subtotal so it can never go negative. `BOGO` treats `minQuantity` as "buy this many, get 1 free" (standard retail meaning) — group size is `minQuantity + 1`, free units = `floor(quantity / groupSize)` — e.g. `minQuantity: 2` ("Buy 2 Get 1 Free") on 6 units gives 2 free units, not 3. Verified via [scripts/test-promotions-e2e.ts](apps/api/scripts/test-promotions-e2e.ts), 19/19 assertions passed, covering all four types, the corrected BOGO math, and expired/deactivated exclusion.

14. **Gift Cards** ([gift-cards module](apps/api/src/gift-cards)) — `POST /gift-cards` (issue, `ACTIVE`, unique `code` per tenant), `GET /gift-cards` (filter by status/customer), `GET /gift-cards/code/:code` (lookup for checkout), `.../redeem` (`{amount, orderId?}`, rejects over-redeem/expired/non-`ACTIVE`, auto-flips to `REDEEMED` when balance hits 0), `.../cancel`, `.../transactions` (history with stored `balanceAfter`). Standalone — `GiftCard` isn't a `PaymentMethod`, so redemption isn't wired into order creation, same non-invasive pattern as Cheques. Verified via [scripts/test-gift-cards-e2e.ts](apps/api/scripts/test-gift-cards-e2e.ts), 18/18 assertions passed.

15. **Fixed Assets & Depreciation** ([fixed-assets module](apps/api/src/fixed-assets)) — `POST /fixed-assets` (`STRAIGHT_LINE` requires `usefulLifeMonths`; `NONE` skips depreciation entirely), `GET /fixed-assets` (filter by branch/active), `.../depreciate` (posts one month of straight-line depreciation — `purchasePrice / usefulLifeMonths`, capped at remaining `currentValue` — Dr Depreciation Expense(5060) → Cr Accumulated Depreciation(1040), rejects on disposed/`NONE`-method/fully-depreciated assets), `.../dispose` (`isActive → false`). Added `1040 Accumulated Depreciation` (ASSET) and `5060 Depreciation Expense` (EXPENSE) to the default Chart of Accounts — no migration needed, `seedChartOfAccounts()` only adds missing codes, so re-running the seed endpoint backfills existing tenants. Adds `DEPRECIATION` to `JournalReferenceType`. Verified via [scripts/test-fixed-assets-e2e.ts](apps/api/scripts/test-fixed-assets-e2e.ts), 16/16 assertions passed.

16. **Fiscal Periods** ([fiscal-periods module](apps/api/src/fiscal-periods)) — `POST /fiscal-periods` (rejects overlapping periods and invalid date ranges), `GET /fiscal-periods`, `.../close` (sets `closedAt`/`closedBy`), `.../reopen`. Per the confirmed decision, **informational only** — `accounting.service.ts`'s `createJournalEntry()` is untouched, so closing a period does not block new postings dated inside it; useful for reporting only for now. Verified via [scripts/test-fiscal-periods-e2e.ts](apps/api/scripts/test-fiscal-periods-e2e.ts), 18/18 assertions passed, including an explicit proof that closing the period covering today does not block a new order's journal entry.

17. **Bank Reconciliation** ([bank-reconciliation module](apps/api/src/bank-reconciliation)) — `POST /bank-statement-entries` (records a statement line against a `ChartOfAccount`), `GET /bank-statement-entries` (filter by account/`isReconciled`), `.../match` (`{journalEntryId}` — validates the journal entry actually has a line against the *same account*, rejects otherwise, sets `isReconciled: true`), `.../unmatch`. Verified via [scripts/test-bank-reconciliation-e2e.ts](apps/api/scripts/test-bank-reconciliation-e2e.ts), 14/14 assertions passed, including rejecting a match against a journal entry with no line on that account.

18. **Budgets** ([budgets module](apps/api/src/budgets)) — `POST /budgets` (`accountId`, `periodName`, `amount`), `GET /budgets` (filter by account/`periodName`), `DELETE /budgets/:id`, `GET /budgets/variance?accountId=&periodName=&fromDate=&toDate=` (looks up the matching `Budget`, sums `JournalEntryLine`s for that account within the given date range as `actual`, returns `variance = actual - budgeted`). **`Budget` has no date-range fields** — only a free-text `periodName` — so the caller must supply `fromDate`/`toDate` explicitly for the variance calculation; this is a schema constraint, not a scope choice. Verified via [scripts/test-budgets-e2e.ts](apps/api/scripts/test-budgets-e2e.ts), 12/12 assertions passed (asserting on the *delta* a new order adds to a shared revenue account, since other test scripts post to the same account/day).
19. **Recurring Transactions** ([recurring-transactions module](apps/api/src/recurring-transactions)) — `POST /recurring-transactions` (`accountId`, `description`, `amount`, `frequency`: `MONTHLY`/`WEEKLY`/`YEARLY`, `nextRunDate`), `GET /recurring-transactions` (filter by `isActive`), `.../deactivate`, `POST /recurring-transactions/run-due` (processes every active transaction whose `nextRunDate` has passed: posts Dr `[accountId]` / Cr Bank(1010) per the confirmed decision, advances `nextRunDate` by its frequency, all atomically per transaction — no scheduler/cron dependency, this is manually triggered). Adds `RECURRING_TRANSACTION` to `JournalReferenceType`. Verified via [scripts/test-recurring-transactions-e2e.ts](apps/api/scripts/test-recurring-transactions-e2e.ts), 16/16 assertions passed, including correct exclusion of not-yet-due and deactivated transactions, correct `nextRunDate` advancement, and idempotent re-runs.

## Milestone 3 Backend Logic — ✅ COMPLETE (automated + manual verification)

All 20 planned backend services are built, type-checked, and each individually verified with its own automated end-to-end test script (listed above) that drives the real running API and asserts against live database state — not just API response shapes.

**A full manual Postman verification pass was completed on top of that** across all 12 features built in the second half of this milestone (Units of Measure, Loyalty Points, Product Serial Numbers, Batch/Expiry Tracking, Cheques, Promotions, Gift Cards, Fixed Assets, Fiscal Periods, Bank Reconciliation, Budgets, Recurring Transactions) — 18/18 manual checks passed, including a cross-feature integration check proving Recurring Transactions correctly feeds into Budget variance calculations. Two real bugs surfaced and were fixed:

- **BOGO promotion math was wrong** — `floor(quantity / minQuantity)` treated `minQuantity` as the group size itself (2 units → 1 free), when standard retail "Buy N Get 1 Free" means `minQuantity` is how many you must buy to earn 1 free unit (group size = `minQuantity + 1`). Fixed in `promotions.service.ts`; "Buy 2 Get 1 Free" on 6 units now correctly gives 2 free units ($20 off), not 3 ($30 off). Also relaxed `discountValue` validation so BOGO promotions no longer require a meaningless positive `discountValue` (defaults to 0) — other promotion types still require it.
- **Chart of Accounts gap on Acme Stores Zimbabwe** — not a code bug (the seeding function already included `1040`/`5060` from the Fixed Assets build) but a data gap: that tenant had *never* had its Chart of Accounts seeded at all, since none of the automated test scripts happened to pick it (they all default to the first `ACTIVE` tenant found, which is `Test Business`). Backfilled via the existing idempotent seed endpoint; `POST /fixed-assets/:id/depreciate` now verified working on that tenant too.

One minor design gap was also found and closed: Product Serial Numbers had no path from `RETURNED` back to `IN_STOCK`. Added `POST /product-serials/:id/restock` (clears `orderId`, optional `branchId` to relocate) — see item 10 above.

**All 20 features are now fully verified — automated test scripts, a full manual Postman pass, and both post-review fixes re-verified. Nothing outstanding in Milestone 3.**

## Milestone 4 — Frontend Integration (In Progress)

Mohsin is building the frontend himself (not the junior dev) directly on `main` in `apps/web`. Next.js 16, App Router, TypeScript, Tailwind v4, Turbopack, port 3001. See Tech Stack section above for the CORS/port setup.

### Confirmed screen list — 32 screens total

Organized to keep the cashier/manager experience simple while giving admins full access to the enterprise features underneath. Several backend features deliberately share one screen because that's what real usage looks like (e.g. a customer's ledger/loyalty/gift cards are all things you'd check while looking at that customer, not on five different pages).

**Auth & Access (2):** 1. Login ✅ built — 2. Business Registration (public signup form)

**Super Admin — Dhanan's platform view, all `SUPER_ADMIN`-only (4):** 3. All Businesses List — 4. Business Detail — 5. Create Branch — 6. Create Till

**Business Dashboard (2):** 7. Admin/Owner Dashboard (sales summary, low-stock alerts, quick links) — 8. Manager Dashboard (branch-scoped, simpler)

**POS / Cashier (3):** 9. POS Checkout (product search, cart, Cash/Card/Bank/Credit/Gift Card) — 10. Receipt/Confirmation — 11. Order History

**Products & Inventory (6):** 12. Product Catalog ✅ built — 13. Product Detail/Edit ✅ built (includes Units of Measure and Batch/Serial info inline, not separate screens) — 14. CSV Bulk Import — 15. Inventory by Branch — 16. Cross-Branch Stock Lookup — 17. Stock Adjustment

**Stock Transfers (2):** 18. Transfers List — 19. Create/Dispatch/Receive Transfer (one screen, status-based buttons)

**Quotations (2):** 20. Quotations List — 21. Create/View Quotation (builder + convert-to-sale)

**Customers & Credit (2):** 22. Customers List — 23. Customer Detail (ledger, credit sales, payments, loyalty points, gift cards — one tabbed screen)

**Suppliers & Purchasing (3):** 24. Suppliers List — 25. Supplier Detail (ledger + payments) — 26. Purchase Orders (list + create + send/receive lifecycle, one screen)

**Returns (1):** 27. Process Return — list + PENDING/APPROVED/REJECTED/COMPLETED status buttons (mirrors Transfers/POs pattern; not just a single create form, since restocking/refund only happen at `.../complete`)

**Gift Cards & Cheques (2):** 28. Gift Cards (issue, list, redeem, history — one screen) — 29. Cheques (record, list, clear/bounce — one screen)

**Promotions (1):** 30. Promotions (list + create/edit combined)

**Accounting Suite (2):** 31. Accounting Dashboard (Chart of Accounts + Journal Entries + Trial Balance as tabs) — 32. Financial Tools (Fixed Assets, Fiscal Periods, Bank Reconciliation, Budgets, Recurring Transactions as tabs, admin-only — low-frequency housekeeping, not daily workflows)

### Agreed build order

Login ✅ → **backend-prep pass** ✅ → Product Catalog ✅ → Product Detail/Edit ✅ → **POS Checkout (next up)** → Admin/Owner Dashboard → Manager Dashboard → rest by priority.

### Backend-prep pass — ✅ DONE (not pending — commit `054f2cb`)

Three gaps found while reviewing the screen plan against actual endpoints, fixed before building Product Catalog/Detail:
- `GET /products/:id` and `PATCH /products/:id` — products previously had no single-record lookup or edit endpoint at all (only bulk CSV create).
- `POST /products/import` and `GET /products/import-status/:jobId` now accept `ADMIN` in addition to `SUPER_ADMIN` (businesses can self-serve import their own catalog). This required a tenant-isolation fix too: `importCsv` used to take `tenantId` as a raw client-supplied query param (safe when only `SUPER_ADMIN` could call it); now an `ADMIN`'s import always targets their own tenant regardless of the query string, and `getImportStatus` checks the job's tenantId against the caller's before returning status.
- `PATCH /promotions/:id` for real in-place editing (previously only create/list/deactivate existed).

Verified via `scripts/test-products-and-promotions-e2e.ts`, 18/18 assertions passed, including the cross-tenant isolation checks.

### Frontend shared infrastructure (apps/web)

- `lib/api.ts` — authenticated fetch wrapper, attaches the Bearer token from the stored session, clears session + redirects to `/login` on 401.
- `lib/auth.ts` — session storage (`localStorage`, key `yourpos_session`), `dashboardPathForRole()` (`ADMIN`/`SUPER_ADMIN` → `/admin`, `MANAGER` → `/manager`, `CASHIER` → `/pos`).
- `lib/useSession.ts` — `useRequireSession()` hook, the standard auth guard for every protected page. **Important gotcha, already hit once:** never read `getSession()` (or anything `typeof window`-dependent) inside a `useState` lazy initializer or directly during render — it returns different values on the server (always null) vs. client (real value), causing a hydration mismatch. The hook's state must start at an identical value on both server and client (e.g. `{status: "loading"}`), with the real check happening once inside a `useEffect`. See the hook's own comments for the full reasoning.
- `components/Spinner.tsx` — shared loading spinner (Lucide `Loader2`), used on every data-fetching page.
- `/admin`, `/manager`, `/pos` currently all render the same `DashboardPlaceholder` component (just a different `title` prop) — a stub proving the login → role-redirect → logout round trip works, not the real dashboards (items 7-8 above, not yet built).

### Design system — apply to every screen going forward

Finalized color palette, implemented as Tailwind `@theme` tokens in `apps/web/app/globals.css` (not inline hex per screen):

| Name | Hex | Where to use |
|---|---|---|
| Navy (primary) | `#0D1B3E` | Navbar, headings, important text |
| Teal (accent) | `#028090` | Buttons, links, active states, borders |
| White | `#FFFFFF` | Page backgrounds, cards |
| Light grey | `#F4F7FA` | Table alternating rows, input backgrounds |
| Dark text | `#1E293B` | Body text, labels |
| Muted text | `#64748B` | Placeholder text, secondary info |
| Success green | `#065F46` on `#E6F9F2` | Success messages, active status badge |
| Warning amber | `#B45309` on `#FEF9EC` | Warnings, low stock alerts, pending badge |
| Error red | `#DC2626` on `#FEF2F2` | Errors, suspended badge, delete buttons |

Also derived (not in the original spec, needed for hover states — adjust if a different darkening amount is wanted): `teal-dark #026570`, `navy-dark #081327`, `error-dark #B91C1C`.

Reusable component classes already defined in `globals.css` (`@layer components`) — use these instead of re-declaring styles per screen: `.input`, `.btn-primary` / `.btn-secondary` / `.btn-danger`, `.badge-success` / `.badge-warning` / `.badge-neutral` / `.badge-error`, `.banner-error` / `.banner-success`, `.card`.

**General design rules for every screen:**
- All buttons need hover states — a darker shade, smooth transition (not an instant color snap).
- All tables have alternating row colors.
- All pages show a loading spinner (`components/Spinner.tsx`) while data is being fetched.
- All modals have a close/cancel button (none built yet — first screen with a modal needs to establish this).
- Desktop only — mobile responsiveness is explicitly not required.
- Lucide React for all icons (named imports only, e.g. `import { Search } from "lucide-react"`).
- Senior-frontend feel: smooth transitions, subtle hover glow/highlight on clickable rows/buttons/links, tasteful spacing and shadow — not flashy.
- **Exception, not yet resolved as a rule:** forms showing validation errors on empty required fields was listed as a general rule but hasn't been retrofitted onto Login/Product Detail (they still rely on native HTML `required`) — treat as guidance for screens not yet built, not a retroactive requirement, unless told otherwise.

**POS Checkout specifically** (not built yet, keep in mind when we get there): needs large text and large buttons — cashiers stand at the counter and may be rushing, so it needs to feel spacious and fast to tap, unlike the denser admin-style screens.

### Open decision for next session

**Product Detail page loads slowly (~1-2s).** Diagnosed, not yet fixed: the 4 API calls (product, units-of-measure, batches, serials) already fire in parallel (`Promise.all`, confirmed via real network timing — all start within 6ms of each other), so that's not the issue. The bottleneck is backend/database round-trip latency itself — each individual call takes 500ms-1.9s even via direct `curl` bypassing the frontend entirely, consistent across repeated runs (likely the same Supabase session-pooler network latency documented elsewhere in this file). Confirmed dev-mode adds only ~150-200ms of overhead on top (not the cause). **Not yet decided:** whether to build a combined "product detail bundle" endpoint (product + UoM + batches + serials in one round-trip) to collapse the wait to roughly one query's latency instead of the slowest-of-four. This is a real backend architecture change, not something to build without discussing first.

### Uncommitted work as of this session's end (awaiting the developer's own testing)

A styling/polish pass (color system + design rules applied to Login/Catalog/Detail/dashboard-stub), a debounced live-search fix on Product Catalog, and a hydration-mismatch bug fix in `lib/useSession.ts` are all complete, verified in-browser, but **deliberately left uncommitted** — per the developer's own workflow preference, he tests changes himself in the browser and explicitly says "commit and push" before any frontend commit lands. If picking this up in a new session, check `git status` in `apps/web` before assuming the working tree is clean.

No other backend work is currently planned; revisit this file if new backend requirements emerge during frontend integration (e.g. endpoints the frontend needs that don't exist yet).

## Design Philosophy — Keep This in Mind for Every New Feature

**"Complexity lives in the database and backend. Simplicity lives in what the user actually sees."**

- Cashiers should only ever see: search product, add to cart, pick payment method, done — 3-4 simple actions, regardless of how much complexity exists underneath.
- Managers see their branch's data only — sales, stock, low-stock alerts, transfers.
- Business admin sees everything, organized into clear sections, not one overwhelming dashboard.
- Every new feature should have sensible defaults so a non-accountant business owner isn't blocked by needing to configure things before the system works.

## Developer's Environment Notes

- Windows laptop, PowerShell terminal
- Two terminals convention: Terminal 1 runs `npm run start:dev` (leave running), Terminal 2 for all other commands
- Sometimes hits intermittent DNS/network errors connecting to Upstash Redis (`ENOTFOUND`, `ETIMEDOUT`) — this is harmless background noise from BullMQ retrying; ignore it unless actively testing CSV import
- GitHub repo: `github.com/mohsin1782005/POS_System`, working branch `main`. The `frontend-dev` branch was originally set aside for a junior dev but never had real content — Mohsin now builds the frontend himself directly on `main` in `apps/web` (see Milestone 4 section above).
