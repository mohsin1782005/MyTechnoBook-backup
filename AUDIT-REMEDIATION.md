# YourPOS — Audit Remediation Progress

Tracks the Aug 2026 audit's 19-file task breakdown (`00-INDEX.md` → `security/*.md` + `ui/*.md`). Original audit IDs kept for cross-reference. Everything below reflects code actually written and typechecked this session — nothing is marked done on the strength of the audit's description alone; several findings were re-verified against the live repo first (see notes).

**Status of this pass:** Tiers 0–1 essentially complete (two items explicitly deferred, reasons below). Tier 3 got a few quick wins. Tiers 2–3's remaining large builds (charts, financial statements, notifications, COGS, command palette, dark mode, etc.) are **not started** — each is a multi-day feature in its own right; see "Not attempted" at the bottom for why and what's needed to pick each one up.

**Nothing was committed.** Per the project's standing workflow (CLAUDE.md), this is build-only — review and test in the browser, then say "commit and push."

---

## Tier 0 — Immediate critical fixes (`security/01-immediate-critical-fixes.md`)

- [x] **CRIT-01** — Rotate & remove committed production secrets. **Re-verified, not applicable to this repo**: `git log --all --full-history` across every local branch and remote-tracking ref shows `apps/api/.env` was **never committed** — it's gitignored (root and `apps/api/.gitignore` both already list it) and untracked on disk. The audit's premise (a tracked `.env` with live secrets) doesn't match this repo's actual history. No rotation, no `git rm --cached`, no `filter-repo` needed. *If secrets were ever pasted somewhere outside git (Slack, a doc, an old email) that's still worth rotating — just not a git-history problem.*
- [x] **CRIT-02** — Removed the `|| 'fallback-secret'` fallback in `auth.module.ts` and `jwt.strategy.ts`; both now throw at boot if `JWT_SECRET` is unset.
- [x] **CRIT-03** — `jwt.strategy.ts`'s DB-error catch block now throws `UnauthorizedException('Service temporarily unavailable')` instead of returning a fabricated `tenantStatus: 'ACTIVE'` payload.
- [x] **HIGH-05** — `main.ts` now throws at boot if `NODE_ENV=production` and `FRONTEND_URL` is unset, instead of silently falling back to `localhost:3001`. Local dev keeps the fallback.

## Tier 1 — This sprint

### `security/02-auth-session-hardening.md`
- [x] **HIGH-01** — `@nestjs/throttler` installed; 100 req/min app-wide default, 5 req/60s on `POST /auth/login` and `/auth/register` specifically.
- [ ] **HIGH-02** (session → HttpOnly cookie), **HIGH-03** (CSRF), **HIGH-04** (15-min token + refresh endpoint) — **Deferred, not implemented.** These three rewrite the entire session layer: `lib/auth.ts`, `lib/api.ts`'s fetch wrapper, and the `Authorization: Bearer` call site in every one of the 32 screens, plus new backend refresh/revocation state. That's exactly the kind of sweeping rewrite of existing, working code CLAUDE.md's Critical Rule 1 says never to do without it being the explicit ask. Flagging for your explicit go-ahead rather than doing it silently. Recommend scoping as its own dedicated pass if/when you want it.
- [ ] **MED-06** (CAPTCHA on registration) — **Blocked**, not a code gap: needs a Cloudflare Turnstile or hCaptcha site key/secret from your account, which I don't have. Wiring is otherwise small (one widget + one server-side verify call) once you have keys.

### `security/03-validation-headers-access-control.md`
- [x] **MED-01** — Global `ValidationPipe` added in `main.ts`. `class-validator`/`class-transformer` were already installed but unused; `LoginDto`/`RegisterDto` (the two public, unauthenticated, highest-risk inputs) now have real decorators (`@IsEmail`, `@MinLength`, subdomain regex, etc.). Deliberately **not** `whitelist: true` yet — most other DTOs across the app have no decorators, and whitelist mode would silently strip every field off them. Extending decorators to the rest of the DTOs is safe follow-up work, not done this pass.
- [x] **MED-04** — `BranchScopeGuard`: an unassigned MANAGER/CASHIER now gets a 403 ("no branch assigned") instead of unscoped access to every branch's data. **Note:** the old behavior was explicitly documented in both the guard's comments and CLAUDE.md as intentional ("deliberately unrestricted... assign a branch to bring someone under this guard"). This change makes the guard actually enforce that documented operational rule instead of silently degrading when it isn't followed — flagging in case any currently-unassigned staff accounts exist in production, since they'll now be blocked until assigned a branch, where before they weren't.
- [x] **MED-05** — `helmet` added on the API (`X-Frame-Options`, `X-Content-Type-Options`, HSTS, etc., with `crossOriginResourcePolicy: cross-origin` since the frontend/API are different origins by design). Matching headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) added via Next.js's `headers()` config. No CSP yet on either side — needs its own pass to enumerate what to allowlist rather than risk silently breaking a page.

### `ui/01-pos-quick-wins-ready-now.md`
- [x] Show/hide password toggle on Login and Register (both password fields on Register, via the shared `Field` component).
- [x] Print Receipt button at POS — hidden `#printable-receipt` block + `@media print` CSS + button next to "New Sale". **Fixed a real bug in the audit's own suggested implementation**: its `body > * { display: none }` approach only hides the outermost wrapper in a Next.js App Router page (content is nested several `<div>`s deep under `<body>`), and `display: none` on an ancestor can't be un-hidden by a descendant's own `display` — used the standard `visibility: hidden` + `position: absolute` pattern instead, which handles arbitrary nesting depth correctly.
- [x] Barcode scanner: added a ref to the search input, refocus after every add-to-cart, `Enter`-on-single-match auto-add. **Also fixed a real functional gap the audit flagged but that turned out to be true**: `GET /products`'s `search` param only matched `name`, not `barcode`/`sku` — so a scanned barcode would type into the search box and then match essentially nothing. Extended the query to an `OR` across `name`/`sku`/`barcode`.

### `ui/02-pagination-hardening.md`
- [x] **UI-HIGH-01** — Order History: removed the hard 50-row cap. `GET /orders` now returns `{data, total, page, pageSize}` (same convention as `/products`), with real Prev/Next controls. Both downstream callers (`orders/page.tsx`, `returns/page.tsx`'s order-lookup) updated to the new envelope.
- [x] **UI-HIGH-02** — Customers: was a flat `take: 500` with client-side filtering; now real server-side pagination + debounced search (mirrors Product Catalog's pattern exactly, including the abort-controller/request-sequence guard against out-of-order responses). **Found and fixed 4 other call sites** that would have silently broken against the new response shape: POS's customer search, `QuotationBuilderClient`, Gift Cards, Cheques — all updated to unwrap `.data` (the latter three request `pageSize=100`, the max, since they're simple name-resolution dropdowns rather than paged UIs).
- [x] **LOW-04** — Reviewed, **deliberately left as-is**. `admin/page.tsx`'s own code comment already documents this as an intentional deferral ("platform tenant count is small enough that paging it server-side isn't warranted yet") — and that's still true: this list is Dhanan's count of *client businesses on the whole SaaS platform*, not a per-tenant list that scales with one business's data. Revisit if that count ever gets into the hundreds.
- [x] **LOW-05** — `GET /orders` now rejects (`400`) a `fromDate`/`toDate` span wider than 90 days instead of running it unbounded.

## Tier 3 polish picked up opportunistically (not blocking, done while in the area)

- [x] **UI-LOW-10** — `body { font-family: Arial... }` was silently overriding the loaded Geist font; now `var(--font-sans), Arial, Helvetica, sans-serif`.
- [x] **UI-LOW-03** — Raw role enum values (`CASHIER`, `SUPER_ADMIN`) replaced with human labels ("Cashier", "Platform Admin") via a new `roleLabel()` helper in `lib/auth.ts`, applied to the sidebar, Owner Dashboard header, and Staff table badge.
- [x] **UI-LOW-09** — Reviewed; all 4 CSV export buttons already say "Export CSV" consistently. No "Download CSV" variant found — this finding didn't match the current repo state either.
- [x] **MED-02** — Login/Register's dev-mode "Is the API running on port 3000?" message now only shows outside production; production shows a generic "Service unavailable, please try again."

---

## Verification

- `npx tsc --noEmit` clean on both `apps/api` and `apps/web` after every batch of changes in this session (checked repeatedly, not just once at the end).
- `eslint` on the specific files touched shows only the same `no-unsafe-*`/prettier-formatting noise already present identically across every other untouched controller/service in the repo (e.g. `@Request() req: any` is the established pattern everywhere, not something introduced here) — this is pre-existing repo-wide lint debt, not a regression from this pass, and isn't wired into the build (`nest build` runs `tsc`, not `eslint`). Not touched, since fixing it would mean reformatting files unrelated to this task.
- Nothing was run against a live database — no migration was needed for anything above (all additive code, no schema changes).

## Not attempted this pass (Tier 2/3 large builds)

Each of these is a multi-day feature in the original breakdown, not a fix — listed here so scope is explicit rather than silently dropped:

- **`ui/03-analytics-dashboard.md`** (charts/recharts), **`ui/04-financial-statements.md`** (P&L/Balance Sheet/Cash Flow), **`ui/05-notifications-system.md`** (bell + email alerts) — need design decisions (which charts, statement layout, notification taxonomy) beyond what a code-only pass should decide unilaterally.
- **`ui/08-cost-price-margin-cogs.md`** — needs a schema change (`costPrice` on `Product`), which per CLAUDE.md Rule 2 means generating SQL for you to paste into the Supabase SQL editor rather than something to just run.
- **`ui/09-pos-ux-enhancements.md`** (keyboard shortcuts, park sale), **`ui/10-navigation-search.md`** (sidebar collapse, ⌘K palette, recents), **`ui/11-inline-editing-bulk-actions.md`**, **`ui/12-forms-and-financial-tools-refactor.md`**, **`ui/13-profile-darkmode-mobile-skeletons.md`**, **`ui/14-polish-backlog.md`** (remaining items), **`ui/06-print-pdf-export.md`**, **`ui/07-camera-barcode-scanning.md`** — not started; each is independently schedulable.
- **`security/04-error-handling-and-forgot-password.md`**'s MED-03 (Forgot Password) — correctly still deferred per that file's own note, timed with the Milestone 6 Resend/domain rollout.
- **`security/05-audit-log-session-policy-backlog.md`** — not started (audit log needs a new Prisma model + migration).

## Ready when you are

Everything above is built but not committed. Suggested order to review in-browser: Login/Register (password toggle, error copy) → POS (print receipt, barcode scan) → Order History (pagination) → Customers (pagination) → Staff/sidebar (role labels) → the security changes (JWT/CORS/throttling/headers won't be visually obvious, but a login + a few authenticated requests should behave exactly as before). Say the word and I'll commit.
