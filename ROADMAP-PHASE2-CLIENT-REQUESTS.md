# YourPOS — Phase 2 Backlog (captured from client conversation, 2026-08-10)

Source: Mohsin's conversation with Dhanan covering POS UX polish, staff credential handling,
data-model gaps, a subscription/demo lifecycle system, data portability, and outstanding
infra items from the earlier audit. Not yet started — this file exists purely to break a
large, unstructured brain-dump into small, independently-committable tasks for when work
resumes. Each task is sized to be its own screen/feature pass: build → test in browser →
stop → wait for approval → commit, per the existing project workflow (see CLAUDE.md
"Workflow convention").

Nothing in this file has been scoped, estimated, or committed as final. **Update
2026-08-10:** Section 0's open questions have all been answered by Dhanan and are recorded
below as decisions — the corresponding sections have been updated to match. No code has been
written yet; this pass is documentation only.

---

## 0. Decisions from Dhanan (2026-08-10) — previously open questions, now resolved

Everything below was blocking work with an open question; each now has an explicit decision.
Corresponding sections elsewhere in this file have been updated to match.

- [x] **Offline mode — reframed, not a CRITICAL RULE 4 violation.** Full RxDB/IndexedDB
  offline-first sync (local writes, sync-on-reconnect, offline order processing) is **still
  NOT approved** — CLAUDE.md's CRITICAL RULE 4 stands unchanged for that. What Dhanan
  actually wants is much narrower: cashiers need **read-only visibility of product names and
  prices when internet is down** (today they'd have to write sales on paper blind, not
  knowing prices or stock). This is "cache the current product list client-side for
  reference" — no local writes, no sync logic, no offline transaction processing. Scoped as
  a new, clearly separate item — **1.9** below — distinct from the still-unapproved RxDB item
  (12.8).
- [x] **Demo-tier feature restrictions — confirmed.** **CSV import** and **Accounting** are
  the two features gated during the 30-day trial. Everything else is available. Section 6.2
  updated to match.
- [x] **Supplier field expansion — confirmed.** Add **address**, **contact person**, and
  **payment terms**, all optional — nothing existing becomes required. Section 4.2 updated
  to match.
- [x] **Customer field expansion for credit — confirmed.** The existing `idNumber` field
  becomes optional in the UI (not required). No new required fields. Address stays scoped as
  previously agreed. Section 4.1 updated to match.
- [x] **"Industry standard" import/export format — confirmed, and elevated in priority.**
  Dhanan wants real accounting-standard export/import (QuickBooks/Xero-style formats) —
  deep, chartered-accountant-level accounting rigor is the flagship feature he's selling, and
  reducing manual bookkeeping is the core value proposition of the whole system. This is now
  a high-priority theme, not a small import task — see Section 8 and Section 10, both
  updated to match.
- [x] **Popup-vs-full-page candidates — confirmed.** Three approved to build as popups/
  modals: post-sale receipt (1.8), quick customer lookup/creation from POS and the Quotation
  builder, and return status transitions. Everything else on the original candidate list in
  Section 7 stays a full page unless raised again later.

---

## 1. POS Screen — Speed & UX

Each of these is small and independently shippable; they're the highest-value, lowest-risk
items in this whole list since POS is the highest-traffic screen in the system.

- [ ] **1.1 — Quick-add via `+`, then a `-` appears once qty > 0.** Currently typing/selecting
  a product adds it once; tapping again for more of the same product should just increment
  quantity. Once an item is in the cart, a `-` control should appear next to it directly (not
  requiring a trip to the cart panel) to decrement/remove.
- [ ] **1.2 — Lock branch/till selection for Cashier and Manager.** Any dropdown allowing
  branch or till selection on POS (and elsewhere) should be read-only/hidden for CASHIER and
  MANAGER roles — they operate their assigned branch/till only. `AuthUser.branchId` already
  exists; this is enforcing it in the UI, matching the backend's existing `BranchScopeGuard`.
- [ ] **1.3 — Persistent search results after selecting a product.** Searching "hammer"
  returns multiple matches (e.g. "Hammer 1.0", "2.0", "3.0"); selecting one to add it to the
  cart should NOT clear the search/dropdown — the cashier should be able to add several
  variants from the same result set without retyping.
- [ ] **1.4 — Payment-method-gated step-up.** CASH / CARD / BANK complete a sale directly, no
  extra auth. CREDIT, gift card redemption, and loyalty point redemption on POS should
  require a manager step-up (credentials — see Section 5 for the general pattern this should
  follow, reusing the existing step-up password pattern from Order Void rather than a new
  one-off mechanism).
- [ ] **1.5 — Return-to-POS on Enter after a completed sale.** Pressing Enter after a sale
  completes should reset the screen for the next transaction, no extra click.
- [ ] **1.6 — Ctrl+P prints the invoice/receipt** directly from the completed-sale state.
- [ ] **1.7 — Show the logged-in staff member's name** somewhere persistent on POS (and
  Manager Dashboard) — a small tag/tooltip identifying who's currently operating that
  till/session.
- [ ] **1.8 — Replace the post-sale full-screen receipt with a popup/modal** on top of the
  POS screen, instead of navigating away — keeps the cashier's flow uninterrupted. (This is
  the first candidate for the popup-over-navigation pattern in Section 7.)
- [ ] **1.9 — Offline read-only reference mode (NEW, decided 2026-08-10 — see Section 0).**
  Narrow, explicitly not RxDB/offline transaction processing:
  (a) **Client-side product cache for reference only.** Cache the current product list
  (name, price, maybe barcode/stock-on-hand snapshot) client-side so POS can still show
  cashiers what something costs and roughly what's in stock when the connection to the API
  drops — display-only, no cart/checkout functionality while offline, no local writes, no
  sync-on-reconnect logic. Needs a decision on cache mechanism (a plain in-memory/
  localStorage snapshot refreshed on each successful load is likely sufficient — no
  IndexedDB/RxDB needed for read-only reference data at this scale).
  (b) **Manual paper-sale entry, once back online, is Manager-only and next-business-day-
  only.** When a cashier has been writing sales on paper during an outage, entering those
  into the system afterward is restricted to a **Manager** role, and only for **the next
  business day** after the outage — never editable/addable for anything older than that.
  Needs a decision on the actual entry mechanism (a flagged/backdated Order creation path? a
  dedicated "manual sale" form?) before scoping further.

---

## 2. Staff Credentials Without Email

Real gap: branch staff (managers/cashiers) at the target business may not have email
addresses. Needs a parallel, non-email credential path.

- [ ] **2.1 — Rename "Invite Staff" → "Add Staff"** on the Owner Dashboard's Staff tab, and
  always capture a staff name (already required, just confirming it stays required).
- [ ] **2.2 — Support two credential-delivery paths on Add Staff:**
  (a) email present → keep existing Resend invite-email flow as-is;
  (b) no email → generate a Staff ID (or reuse an email-shaped placeholder identifier — needs
  a decision on what actually gets used as the `User.email`/login identifier when there's no
  real email, since `email` is currently `@unique` and required) plus a temp password, and
  display both to the admin on-screen to hand over manually. No email attempt in this path.
- [ ] **2.3 — Force password change on first login** for any staff account created via the
  manual-credential path (and arguably the email path too, since the current invite flow's
  temp password is never rotated). Needs a `mustChangePassword` flag or equivalent, checked
  at login and enforced before the rest of the app is reachable.

---

## 3. Branch-Scoped Views

- [ ] **3.1 — Accounting Dashboard, when opened by a MANAGER, shows only their branch's
  data**, not tenant-wide. (Admin keeps full tenant view.) Needs checking whether
  `JournalEntry`/`ChartOfAccount` currently carry a `branchId` at all — if not, this may need
  a schema addition, since accounting is currently modeled tenant-wide, not per-branch.
- [ ] **3.2 — Add an explicit "All Branches" option** everywhere in the Admin Dashboard that
  currently has a branch selector, so Admin can see aggregate data without picking one branch
  at a time.

---

## 4. Data Model Gaps — Customers & Suppliers

- [ ] **4.1 — Customer fields for credit — confirmed scope (see Section 0).** Make the
  existing `idNumber` field **optional** in the UI (it's already in the schema — this is a
  form/validation change, not a schema change). No new required fields. Address stays scoped
  as previously agreed.
- [ ] **4.2 — Supplier fields — confirmed scope (see Section 0).** Add **address**,
  **contact person**, and **payment terms** as new optional fields on `Supplier` — additive
  schema change, nothing existing becomes required.
- [ ] **4.3 — Searchable customer selector everywhere** a customer dropdown currently exists
  (POS, Customer Detail, Gift Cards, Quotations, etc.) — search by name AND customer ID, not
  a plain `<select>`. One shared component, reused everywhere, rather than one-off per screen.
- [ ] **4.4 — Searchable supplier selector**, same pattern as 4.3, applied to Purchase Orders
  and any other supplier-picking UI.
- [ ] **4.5 — Purchase Order line cost price becomes optional at creation time.** Sometimes
  the cost isn't known when the PO is raised — allow entering/editing it later (e.g. at
  receive time) rather than requiring it upfront. Needs checking how `PurchaseOrderItem`'s
  cost feeds the existing Dr Inventory/Cr Accounts Payable posting at `.../receive` — that
  logic currently assumes cost is known; a null-cost PO needs an explicit decision on what
  happens at receive if it's still unset.

---

## 5. Generalized Step-Up Authority Ladder

Currently only Order Void has step-up re-authentication (a Manager/Admin re-types their own
password). The ask is to generalize this into a real authority ladder:

- [ ] **5.1 — Cashier-initiated sensitive actions require a Manager step-up** (their own
  password, same pattern as Order Void) — e.g. Stock Transfers, and other cashier actions
  flagged as "trust issues" (needs the specific action list confirmed, not just Transfers).
- [ ] **5.2 — Manager-initiated sensitive actions require an Admin step-up** — a tier above
  what exists today (currently Manager's own password is sufficient for Order Void; this adds
  a second tier where certain Manager actions need Admin approval instead).
- [ ] **5.3 — Audit where Admin is currently required to step up unnecessarily** and remove
  it — Admin is the top of the chain and generally shouldn't need to re-verify against anyone.

This is architecturally bigger than the other items — it's a generalized "who can approve
what" matrix, not a single feature. Worth scoping as its own small design pass before
touching code (which endpoints, which role pairs, one reusable guard vs. per-endpoint checks).

---

## 6. Subscription Lifecycle — 30-Day Demo → Paid → Renewal

This is the single largest item in this list — a full trial/subscription lifecycle, not a
UX tweak. Breaking it into stages:

- [ ] **6.1 — New registrations auto-start a 30-day trial, no Super Admin approval needed.**
  This changes the current PENDING→ACTIVE approval gate specifically for new signups — they
  become usable immediately, with an expiry timestamp instead of requiring `approveTenant()`.
  Needs a `Tenant.trialEndsAt` (or similar) field, additive migration.
- [ ] **6.2 — Demo-tier feature gating — confirmed scope (see Section 0).** **CSV import**
  and **Accounting** are gated during the 30-day trial; every other feature is available.
  Apply `enabledFeatures`-style gating (or a new parallel flag) to just these two.
- [ ] **6.3 — Expiry warning email** via Resend, sent as the trial approaches its end (exact
  lead time TBD — client said "expiring" notice, didn't give a specific day count; 23/30 used
  as a placeholder above, confirm with Dhanan).
- [ ] **6.4 — In-app "upgrade to full system" prompt**, shown during and at the end of trial —
  lets the business owner pick a subscription timeline and submit an upgrade request.
- [ ] **6.5 — Super Admin "Demo Businesses" tab** — a dedicated view listing trial tenants,
  their contact info, and pending upgrade requests, with Approve / Suspend actions (both
  already exist for regular tenants) plus a new **Delete** action (doesn't exist anywhere yet
  — needs a decision on hard-delete vs. the existing soft-delete pattern used for
  Products/Gift Cards, given audit-trail concerns already documented elsewhere in the system).
- [ ] **6.6 — "Paid" badge on Super Admin dashboard** once an upgrade is approved, showing the
  tenant's subscription end date (schema already has `Tenant.subscriptionStart`/`subscriptionEnd`
  — this may mostly be wiring existing fields into the UI rather than new schema).
- [ ] **6.7 — Subscription expiry countdown** — both business owner and Super Admin see an
  "expiring in X days" indicator once a paid subscription is within 30 days of its end date.
- [ ] **6.8 — Renewal request flow**, mirroring 6.4's trial-upgrade flow — owner picks a new
  timeline, submits a request, Super Admin approves, extends `subscriptionEnd`.

Recommend treating 6.1–6.3 (trial mechanics) and 6.4–6.8 (upgrade/renewal request loop) as two
separate work chunks — the second half depends on the first existing, but is a materially
bigger scope on its own.

---

## 7. Reduce Full-Page Navigation — Popup Conversions (decided 2026-08-10, see Section 0)

Dhanan picked three from the original candidate menu — these are now real tasks. Everything
else on the original list stays a full page unless raised again later.

**Approved — build as popups/modals:**
- [ ] **7.1 — Post-sale receipt on POS** (same item as 1.8 above — highest value, most
  frequent action).
- [ ] **7.2 — Quick customer lookup/creation from POS and the Quotation builder**, as a
  popup/modal — avoids leaving the sale/quotation flow to add or find a customer. Likely
  shares its search component with 4.3's searchable customer selector, just surfaced in a
  modal instead of a full navigation.
- [ ] **7.3 — Return status transitions (approve/reject/complete)** as a popup/modal,
  instead of the current full Process Return screen's inline buttons.

**Considered, not picked — stays a full page/current pattern unless raised again:**
- Per-row stock adjustment (already a modal today on Inventory by Branch — no change).
- Stock Transfer dispatch/receive/cancel actions (currently inline on the list — no change).

---

## 8. Data Portability — Accounting-Grade Export + Industry-Standard Import ⭐ HIGH PRIORITY

**Elevated 2026-08-10 (see Section 0):** this is not a small import task. Dhanan confirmed he
wants real accounting-standard export/import (QuickBooks/Xero-style formats), because deep,
chartered-accountant-level accounting rigor is the flagship feature he's selling — reducing
manual bookkeeping is the core value proposition of the whole system. Treat this section (and
Section 10's verification pass) as a major theme, not a checklist item to slot in wherever
convenient.

- [ ] **8.1 — Accounting-standard export.** Chart of Accounts, Journal Entries, Trial
  Balance (and likely Income Statement/Balance Sheet given Section 10's rigor bar) exported
  in a QuickBooks (IIF or QBO-compatible CSV) and/or Xero CSV-compatible format, not just a
  generic dump — this is what actually lets a chartered accountant reviewing the books
  import them into tools they already trust. Other records (inventory, customers) still need
  export too, but in a general format — see 8.3.
- [ ] **8.2 — Import format upgrade.** Current CSV import (Milestone 3/4 work) is YourPOS's
  own schema-specific format. Move toward a recognized industry-standard format for anything
  with a real standard to target (accounting data — see 8.1's formats). Dhanan will
  personally reshape messy client exports from Gofrugal/NetTrade or other old systems into
  whatever YourPOS accepts, so the import contract needs to be stable and well-documented
  either way.
- [ ] **8.3 — Confirm the exact accounting export/import spec before building** (largely
  answered by Section 0's decision, still needs a short confirmation pass): target
  QuickBooks IIF/CSV and/or Xero CSV specifically for accounting data — general retail/
  inventory data has no equivalent universal standard, so that stays "a stable, documented
  YourPOS CSV schema" rather than adopting someone else's format wholesale.

---

## 9. Contextual Help

- [ ] **9.1 — Hover tooltips / info icons on tabs and key feature areas**, especially
  Accounting and other non-obvious sections, explaining what that section does. System-wide
  pass, but can be rolled out incrementally per-section rather than all at once.

> **Note (2026-08-10):** Dhanan wants something broader than this — see the new **Section
> 13** ("Contextual Guiding Notifications/Tooltips"). This item may end up subsumed into that
> broader mechanism rather than built separately; revisit once Section 13.1's design pass
> happens.

---

## 10. Accounting Integration Verification ⭐ HIGH PRIORITY

**Elevated 2026-08-10 alongside Section 8 (see Section 0)** — accounting is the flagship,
chartered-accountant-level feature Dhanan is selling, so this stops being routine regression
testing and becomes a real rigor bar the system needs to clear.

- [ ] **10.1 — Audit that accounting stays correctly linked to sales and all other
  transaction-producing modules.** Much of this already exists (Orders, Returns, Purchase
  Orders, Cheques, Fixed Assets, Recurring Transactions all post journal entries per
  CLAUDE.md's existing build history) — this is a verification/regression pass to confirm
  nothing has drifted, not new integration work, unless the audit finds a real gap.
- [ ] **10.2 — Chartered-accountant-level correctness review, not just internal
  consistency.** Beyond "debits equal credits" and "the balance sheet balances" (already
  verified in this codebase's history), review whether the accounting logic would hold up to
  an actual accountant's expectations — proper accrual handling, correct account
  classification, whether computed-COGS (this system's documented choice over ledger-derived
  COGS) is defensible under real audit scrutiny, and whether the new accounting-standard
  export formats (Section 8.1) round-trip cleanly into QuickBooks/Xero without a human having
  to hand-fix the numbers.

---

## 11. Marketing Landing Page

- [ ] **11.1 — Build a landing page** describing YourPOS's features with a clear path to
  Business Registration. No domain/branding decided yet — build it generically (placeholder
  name/logo) so it's easy to reskin once naming is finalized. Lowest technical risk item in
  this whole list; can be built in parallel with anything else.

---

## 12. Outstanding Infra Items (carried over from the prior audit)

The infra audit already confirmed these 4 are done and need no further action: **Supabase**,
**Upstash Redis** (CSV import queue), **BullMQ CSV import**, **Resend**. The remaining 8 from
that audit, if still wanted per this conversation:

- [ ] **12.1 — Wildcard subdomain routing** (`businessname.yourpos.com` per tenant) — not
  built at all currently; single shared Vercel URL. Real architectural work (Next.js
  middleware + tenant resolution by subdomain instead of login-time JWT claims).
- [ ] **12.2 — Cloudflare DNS/SSL for wildcard subdomains** — depends on 12.1 existing first.
- [ ] **12.3 — Sentry error monitoring** — not integrated in either app.
- [ ] **12.4 — UptimeRobot** — not set up.
- [ ] **12.5 — Always-warm hosting** — confirmed not currently needed at this traffic level;
  revisit if/when real usage numbers justify it.
- [ ] **12.6 — Vercel usage monitoring** — ops task (check the dashboard directly), not dev work.
- [ ] **12.7 — Gemini AI / AI analytics chat** — already correctly tracked as Milestone 5,
  not started. No change from prior status.
- [ ] **12.8 — RxDB/offline-first POS (full local writes + sync-on-reconnect)** — still
  **NOT approved**, per Section 0's 2026-08-10 decision. CLAUDE.md's CRITICAL RULE 4 stands
  unchanged for this. Do not start without an explicit, deliberate decision from Dhanan
  reversing that rule. **Not the same item** as 1.9's read-only offline product reference
  cache, which is approved and narrowly scoped.

---

## 13. Contextual Guiding Notifications/Tooltips — System-Wide (NEW, 2026-08-10, see Section 0)

Broader than Section 9's original ask (passive hover tooltips, mainly flagged for
Accounting). Dhanan wants a genuine **contextual guidance system across the whole app** —
not just hover-to-reveal info icons, but proactive, in-context nudges/notifications that
help a non-expert user (especially around Accounting, but system-wide) understand what
they're looking at and what to do next.

- [ ] **13.1 — Scope what "guiding notification" means concretely** before building: a
  dismissible in-context banner/toast triggered by page/state (e.g. "This is your first
  Journal Entry — here's what debit and credit mean")? A persistent help panel? Both? Needs
  a short design pass — this is a materially different (and bigger) pattern than Section
  9's static tooltips, not just "more tooltips."
- [ ] **13.2 — System-wide rollout, not Accounting-only.** Whatever pattern is chosen in
  13.1 should be built once as a reusable component/mechanism, then rolled out incrementally
  across sections — same incremental-rollout approach already planned for Section 9's
  tooltips, just with a b
  roader mechanism.

Relationship to Section 9: 9.1's static hover tooltips may end up folding into this system
once 13.1 is scoped, rather than being built as a separate, narrower mechanism — worth
revisiting Section 9 once 13.1's design pass happens.

---

## 14. Set Aside for Follow-Up (NEW, 2026-08-12)

Three items surfaced during tonight's Section 5 work, deliberately not built tonight —
documented here for tomorrow, no code changed yet.

- [ ] **14.1 — Quotation visibility for Cashier.** Confirm/document current behavior: can a
  Cashier see their own unconverted draft quotations later, or is visibility Manager/Admin-
  only? If a Cashier currently can't find their own drafts again, that's a real usability gap
  worth fixing so an abandoned quote isn't effectively lost.
- [ ] **14.2 — Restrict standalone Gift Card redemption for Cashier — real security gap.** A
  Cashier can currently redeem a gift card directly from the Gift Cards tab, disconnected from
  any sale, bypassing the Manager step-up that already applies when redemption happens as part
  of a POS transaction (Section 5.1). Either remove standalone redemption access for Cashier
  entirely (Manager/Admin keep it), or require the same step-up on that tab too — recommend an
  approach before building, then confirm.
- [ ] **14.3 — Convert several full-page navigations into popups for Cashier**: Order History,
  New Quotation, Cross-Branch/Inventory Lookup, Gift Cards, Customers should open as a
  moderate-sized popup/modal over POS (roughly 70-80% of viewport, scrollable if needed)
  instead of navigating to a separate page — keeps the cashier's flow uninterrupted. Reuse the
  existing popup mechanism already built for the post-sale receipt (7.1/1.8) rather than
  building a new one. Needs its own design pass (one shared modal framework vs. per-screen)
  before building — related to, but a distinct/larger ask than, Section 7's original three
  approved popup conversions.

---

## 15. End-of-Project Infra Additions + Milestone 5 Preview (NEW, 2026-08-12)

Documentation only, nothing built or scoped yet — captured here so these aren't lost, to be
prioritized and properly scoped when picked up.

**Infra additions, targeted for the end of the project (once most features are built):**
- [ ] **15.1 — Clerk.** Evaluate as a potential replacement/addition to the current Supabase
  Auth setup, or as a new capability entirely. Needs scoping before anything else: what
  problem is Clerk actually meant to solve here that Supabase Auth doesn't already cover? No
  gap has been identified yet — this is an evaluation, not a confirmed migration.
- [ ] **15.2 — PostHog.** Product analytics / event tracking. Not yet integrated anywhere in
  either app.
- [ ] **15.3 — Sentry.** Error monitoring. Already tracked as not integrated in Section 12.3
  (carried over from the original infra audit) — listed here again as part of the same
  end-of-project batch, not a new/duplicate item.
- [ ] **15.4 — Load testing.** A proper load/stress test pass against the live system,
  scheduled for the end of the project once most features are built — validates the app holds
  up under realistic multi-branch/multi-till concurrent usage (the target deployment is 10
  branches, ~60 tills) before final handover.

**Milestone 5 preview — separate from this Phase 2 roadmap entirely**, noted here only as
the next milestone once Phase 2 wraps:
- [ ] **15.5 — AI-powered analytics dashboard for Admin.**
- [ ] **15.6 — Natural-language chatbot for business analytics** — e.g. "what were my top
  products last week," answered conversationally, pulling from the existing analytics
  endpoints (revenue trend, top products, hourly sales, COGS, etc. — all already built per
  CLAUDE.md's Milestone 4 backend-additions history).

**Update 2026-08-13: Milestone 5 has actually started** (chatbot + insight cards + chart
summaries, Gemini 2.5 Flash, cost-gated architecture - classification/phrasing only, never
open-ended reasoning over raw data). All three backend pieces are now built, wired behind
`TrialGateGuard`/`ADMIN`-only, and self-tested; the Admin Dashboard's new "AI Dashboard" tab
(chat + insight cards + chart summaries UI) is built too. One thing that must not be
forgotten at handover: **`GEMINI_API_KEY` in `apps/api/.env` is currently Mohsin's own
personal Gemini Pro account key, a temporary bridge** - not Dhanan's own billing. This needs
to be swapped for a key on the client's own Google Cloud/AI Studio account before production
handover. Flagged here and in a comment directly above the env var itself so it isn't missed.

**Correction, later the same day:** the note above originally said this bridge key was
verified on "the standard paid tier" - that was wrong. A live 429 proved it's actually on
Google's **free tier, hard-capped at 20 requests/day total** for gemini-2.5-flash (shared
across chatbot classify+phrase calls, insight-card phrasing, and chart-summary phrasing).
That's roughly one chatbot question plus a couple of insight cards before the key stops
working for the rest of the day - well below real usage. Every AI call in this feature
already has a non-AI deterministic fallback (a plain-template sentence instead of an
AI-phrased one) so the feature never breaks or shows a wrong message when the quota runs
out, but daily testing/usage against this specific key is bottlenecked until it's replaced
or billing is enabled on that personal Google Cloud project (likely raises the cap at
trivial real cost - see the cost estimate above).

---

## 16. End-of-Project Hardening (NEW, 2026-08-12)

Documentation only, nothing built or scoped yet — a full-codebase pass, not tied to any one
screen, scoped for the very end of the project once all features are built, per the existing
plan. Captured here so these aren't lost.

- [ ] **16.1 — Authentication & authorization audit.** A full review pass of every auth/authz
  mechanism built across the whole project (JWT strategy, the step-up ladder from Section 5,
  `BranchScopeGuard`, `MustChangePasswordGuard`, `TrialGateGuard`, etc.) to confirm consistency
  and catch any gaps, once all features are built.
- [ ] **16.2 — Caching strategy.** Evaluate cache-aside vs. write-through patterns for
  read-heavy endpoints (dashboard analytics, product catalog) if performance ever requires it.
  Not currently needed — consistent with tonight's earlier decision not to add Redis
  dependencies speculatively; revisit only if a real, measured slow-query problem emerges.
- [ ] **16.3 — Rate limiting review.** Confirm the existing NestJS in-memory throttler (already
  built) is applied consistently across all sensitive endpoints, not just auth.
- [ ] **16.4 — Load balancing / horizontal scaling readiness.** Evaluate whether the current
  single-instance Render/Railway deployment needs to move to multiple instances, and what that
  would require — e.g. moving rate limiting to Redis if scaled horizontally, since in-memory
  throttling doesn't share state across instances (flagged as a future consideration earlier
  tonight too).
- [ ] **16.5 — Environment/secret management review.** Audit all current secrets
  (`JWT_SECRET`, `DATABASE_URL`, `TURNSTILE_SECRET_KEY`, `REDIS_URL`, Resend keys, etc.) for
  proper handling, confirm nothing's been accidentally logged or exposed, and evaluate whether
  a dedicated secrets manager (beyond Render's env var dashboard) is worth adopting given this
  becomes a production system for a real business.

---

## Suggested sequencing for tomorrow

**Update 2026-08-10:** Section 0's open questions are now resolved (see above), so item 5
below is unblocked, and Section 8/10 (accounting-grade export/import) has been elevated to a
high-priority theme per Dhanan — factor that into whatever order is actually picked next,
even though the list below hasn't been fully re-sequenced yet.

Smallest/highest-value first, in roughly this order:
1. Section 1 (POS UX, including new 1.9 offline reference mode) — highest traffic screen,
   mostly additive frontend changes, no schema risk.
2. Section 3.2 (All Branches option) + Section 4.3/4.4 (searchable dropdowns) — small,
   reusable component work.
3. Section 2 (staff credentials without email) — needed before the target business can
   really onboard.
4. Section 5 (step-up ladder) — needs its own short design pass first (see note in that
   section).
5. Section 6 (subscription lifecycle) — biggest item; Section 0's open questions are now
   answered, so this is unblocked.
6. Section 8 + Section 10 (accounting-grade export/import + verification) — now flagged
   high priority, flagship-feature territory; worth pulling forward from its original
   position once Sections 1–5 are through.
7. Sections 4.1/4.2 (data model expansion, both now confirmed-scope), 7 (approved popup
   conversions), 11 (landing page), 9 + 13 (contextual help/guidance), 12 (infra) — schedule
   based on what Dhanan prioritizes once he reviews this doc.
