"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import {
  Gift,
  PlusCircle,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Minus,
  Ban,
  Search,
  Trash2,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/currency";
import type { StoredSession } from "@/lib/auth";
import type {
  Customer,
  GiftCard,
  GiftCardStatus,
  GiftCardTransaction,
  PaginatedCustomers,
} from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import DashboardLayout from "@/components/DashboardLayout";
import CustomerSelect from "@/components/CustomerSelect";

const STATUS_LABELS: Record<"" | GiftCardStatus, string> = {
  "": "All statuses",
  ACTIVE: "Active",
  REDEEMED: "Redeemed",
  EXPIRED: "Expired",
  CANCELLED: "Cancelled",
};

function statusBadgeClass(status: GiftCardStatus) {
  switch (status) {
    case "ACTIVE":
      return "badge-success";
    case "REDEEMED":
      return "badge-neutral";
    case "EXPIRED":
    case "CANCELLED":
      return "badge-error";
  }
}

export default function GiftCardsPage() {
  const session = useRequireSession();
  if (!session) return null;
  return (
    <DashboardLayout session={session}>
      <GiftCardsContent session={session} />
    </DashboardLayout>
  );
}

// Section 7: pulled out so POS's "Gift Cards" popup can render this exact
// screen inside a Modal instead of navigating away. Takes `session` as a
// prop rather than calling useRequireSession() itself, same reasoning as
// OrderHistoryContent.
export function GiftCardsContent({ session }: { session: StoredSession }) {
  const [giftCards, setGiftCards] = useState<GiftCard[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<"" | GiftCardStatus>("");
  const [search, setSearch] = useState("");

  const [expanded, setExpanded] = useState<string | null>(null);
  const [transactionsByCard, setTransactionsByCard] = useState<
    Record<string, GiftCardTransaction[]>
  >({});
  const [transactionsLoading, setTransactionsLoading] = useState<string | null>(null);

  const [isIssueOpen, setIsIssueOpen] = useState(false);

  const canManage = session.user.role === "ADMIN" || session.user.role === "MANAGER";

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      const qs = params.toString();
      setGiftCards(await apiFetch<GiftCard[]>(`/gift-cards${qs ? `?${qs}` : ""}`));
      setError(null);
    } catch {
      setError("Could not load gift cards.");
    } finally {
      setIsLoading(false);
    }
  }, [status]);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  useEffect(() => {
    (async () => {
      try {
        // GET /customers now returns a {data,total,page,pageSize} envelope
        // (UI-HIGH-02); pageSize=100 (the max) for this name-resolution lookup.
        const result = await apiFetch<PaginatedCustomers>("/customers?pageSize=100");
        setCustomers(result.data);
      } catch {
        // Non-fatal: customer names just won't resolve, the code/balance still show.
      }
    })();
  }, []);

  async function toggleExpand(card: GiftCard) {
    const next = expanded === card.id ? null : card.id;
    setExpanded(next);
    if (next && !transactionsByCard[card.id]) {
      setTransactionsLoading(card.id);
      try {
        const txns = await apiFetch<GiftCardTransaction[]>(`/gift-cards/${card.id}/transactions`);
        setTransactionsByCard((prev) => ({ ...prev, [card.id]: txns }));
      } catch {
        setTransactionsByCard((prev) => ({ ...prev, [card.id]: [] }));
      } finally {
        setTransactionsLoading(null);
      }
    }
  }

  const query = search.trim().toLowerCase();
  const visible = query
    ? giftCards.filter((gc) => gc.code.toLowerCase().includes(query))
    : giftCards;

  const customerName = (customerId?: string | null) =>
    customerId ? (customers.find((c) => c.id === customerId)?.name ?? null) : null;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <Gift className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Gift Cards</h1>
            <p className="text-sm text-muted-text">{giftCards.length} gift cards</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canManage && (
            <button onClick={() => setIsIssueOpen(true)} className="btn-primary">
              <PlusCircle className="h-4 w-4" />
              Issue gift card
            </button>
          )}
        </div>
      </div>

      <div className="card flex flex-wrap items-end gap-4 p-5">
        <label className="flex flex-1 flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Search by code</span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="e.g. GIFT-1234"
              className="input w-full pl-9"
            />
          </div>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Status</span>
          <select
            value={status}
            onChange={(e) => {
              setIsLoading(true);
              setStatus(e.target.value as "" | GiftCardStatus);
            }}
            className="input"
          >
            {(Object.keys(STATUS_LABELS) as ("" | GiftCardStatus)[]).map((s) => (
              <option key={s || "all"} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      <div className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-navy text-xs uppercase tracking-wide text-white">
            <tr>
              <th className="w-8 px-4 py-3" />
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3 text-right">Balance</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Expiry</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={6} className="px-4 py-8">
                  <Spinner label="Loading gift cards..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && visible.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-text">
                  {giftCards.length === 0
                    ? "No gift cards yet."
                    : `No gift cards match "${search}".`}
                </td>
              </tr>
            )}
            {!isLoading &&
              visible.map((gc, i) => {
                const isOpen = expanded === gc.id;
                return (
                  <Fragment key={gc.id}>
                    <tr
                      onClick={() => toggleExpand(gc)}
                      className={`cursor-pointer border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                        i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                      }`}
                    >
                      <td className="px-4 py-3 text-muted-text">
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium text-dark-text">{gc.code}</td>
                      <td className="px-4 py-3 text-muted-text">
                        {customerName(gc.customerId) ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-navy">
                        {formatCurrency(gc.currentBalance)}
                        {gc.initialValue && (
                          <span className="ml-1 text-xs font-normal text-muted-text">
                            / {formatCurrency(gc.initialValue)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={statusBadgeClass(gc.status)}>{gc.status}</span>
                      </td>
                      <td className="px-4 py-3 text-muted-text">
                        {gc.expiryDate ? new Date(gc.expiryDate).toLocaleDateString() : "—"}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-t border-zinc-100 bg-light-grey/40">
                        <td />
                        <td colSpan={5} className="px-4 py-3">
                          <GiftCardExpandedRow
                            card={gc}
                            transactions={transactionsByCard[gc.id]}
                            isLoadingTransactions={transactionsLoading === gc.id}
                            canManage={!!canManage}
                            onChanged={async () => {
                              await load();
                              try {
                                const txns = await apiFetch<GiftCardTransaction[]>(
                                  `/gift-cards/${gc.id}/transactions`,
                                );
                                setTransactionsByCard((prev) => ({ ...prev, [gc.id]: txns }));
                              } catch {
                                // Non-fatal - history just won't refresh immediately.
                              }
                            }}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
          </tbody>
        </table>
      </div>

      {isIssueOpen && (
        <IssueGiftCardModal
          onClose={() => setIsIssueOpen(false)}
          onIssued={async () => {
            setIsIssueOpen(false);
            await load();
          }}
        />
      )}
    </div>
  );
}

function GiftCardExpandedRow({
  card,
  transactions,
  isLoadingTransactions,
  canManage,
  onChanged,
}: {
  card: GiftCard;
  transactions: GiftCardTransaction[] | undefined;
  isLoadingTransactions: boolean;
  canManage: boolean;
  onChanged: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"none" | "redeem">("none");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  function reset() {
    setMode("none");
    setAmount("");
    setError(null);
  }

  async function handleRedeem(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const value = Number(amount);
    if (!value || value <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    setIsSubmitting(true);
    try {
      await apiFetch(`/gift-cards/${card.id}/redeem`, {
        method: "POST",
        body: JSON.stringify({ amount: value }),
      });
      reset();
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not redeem this gift card.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCancel() {
    setError(null);
    setIsSubmitting(true);
    try {
      await apiFetch(`/gift-cards/${card.id}/cancel`, { method: "POST" });
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not cancel this gift card.");
    } finally {
      setIsSubmitting(false);
    }
  }

  // Real delete, not a status change - a card with no redemption/reversal history is
  // removed outright; one that has any is deactivated (CANCELLED) instead, same
  // try-delete/fall-back-to-cancel pattern as Product Catalog's delete.
  async function handleDelete() {
    setError(null);
    setIsDeleting(true);
    try {
      await apiFetch(`/gift-cards/${card.id}`, { method: "DELETE" });
      setIsDeleteOpen(false);
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not delete this gift card.");
      setIsDeleting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {/* Standalone redemption (disconnected from a POS sale) is ADMIN/MANAGER-only,
            same as Cancel/Delete below. A Cashier redeeming during checkout goes through
            POS's own gift-card flow instead, which collects the Section 1.4 manager
            step-up before calling this same /redeem endpoint - the backend already
            enforces that step-up server-side (requireStepUpForCashier), but this screen
            has no form for entering it, so a Cashier here would only ever hit a raw
            "Manager approval is required" error. Hiding the button avoids that dead end. */}
        {canManage && card.status === "ACTIVE" && (
          <button
            onClick={() => setMode(mode === "redeem" ? "none" : "redeem")}
            className="btn-secondary"
          >
            <Minus className="h-4 w-4" />
            Redeem
          </button>
        )}
        {canManage && card.status === "ACTIVE" && (
          <button disabled={isSubmitting} onClick={handleCancel} className="btn-danger">
            <Ban className="h-4 w-4" />
            Cancel card
          </button>
        )}
        {/* Hidden once CANCELLED/REDEEMED - both are terminal states, same as other
            screens (Purchase Orders, Transfers) collapsing their actions once a record
            is done. A card only reaches REDEEMED by being fully redeemed, so it always
            has transaction history and could never hard-delete; a CANCELLED card most
            often got there via a delete that fell back for the same reason. Either way,
            offering Delete again here would just re-trigger the same pointless
            fallback. */}
        {canManage && card.status !== "CANCELLED" && card.status !== "REDEEMED" && (
          <button onClick={() => setIsDeleteOpen(true)} className="btn-danger">
            <Trash2 className="h-4 w-4" />
            Delete card
          </button>
        )}
      </div>

      {mode === "redeem" && (
        <form onSubmit={handleRedeem} className="card flex flex-col gap-3 p-5">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">
              Amount (balance: {formatCurrency(card.currentBalance)})
            </span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="input w-40"
              autoFocus
            />
          </label>

          {error && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={reset} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={isSubmitting} className="btn-primary">
              {isSubmitting ? "Redeeming..." : "Redeem"}
            </button>
          </div>
        </form>
      )}

      {mode === "none" && error && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-text">
          Transaction history
        </p>
        {isLoadingTransactions && <Spinner label="Loading history..." />}
        {!isLoadingTransactions && (transactions?.length ?? 0) === 0 && (
          <p className="text-sm text-muted-text">No transactions yet.</p>
        )}
        {!isLoadingTransactions && transactions && transactions.length > 0 && (
          <div className="flex flex-col gap-1">
            {transactions.map((t) => {
              const amt = Number(t.amount);
              return (
                <div key={t.id} className="flex items-center justify-between text-sm">
                  <span className="text-muted-text">
                    {new Date(t.createdAt).toLocaleString()}
                    {t.orderId && ` · Order #${t.orderId.slice(0, 8)}`}
                  </span>
                  <span className={amt >= 0 ? "text-error" : "text-success"}>
                    {amt >= 0 ? "-" : "+"}
                    {formatCurrency(Math.abs(amt))}
                  </span>
                  <span className="w-24 text-right font-medium text-navy">
                    {formatCurrency(t.balanceAfter)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {isDeleteOpen && (
        <Modal title="Delete gift card" onClose={() => (isDeleting ? undefined : setIsDeleteOpen(false))}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-dark-text">
              Delete <span className="font-medium">{card.code}</span>? This cannot be
              undone.
            </p>
            <p className="text-sm text-muted-text">
              If it has any redemption or reversal history, it will be cancelled instead
              of deleted, so that history stays intact.
            </p>
            {error && (
              <p className="banner-error">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsDeleteOpen(false)}
                disabled={isDeleting}
                className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={isDeleting}
                className="btn-danger disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isDeleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function IssueGiftCardModal({
  onClose,
  onIssued,
}: {
  onClose: () => void;
  onIssued: () => Promise<void>;
}) {
  const [code, setCode] = useState(() => `GIFT-${Math.floor(100000 + Math.random() * 900000)}`);
  const [initialValue, setInitialValue] = useState("");
  // Section 4.3: CustomerSelect owns its own search now.
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [expiryDate, setExpiryDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!code.trim()) {
      setError("A code is required.");
      return;
    }
    const value = Number(initialValue);
    if (!value || value <= 0) {
      setError("Enter an initial value greater than zero.");
      return;
    }
    setIsSubmitting(true);
    try {
      await apiFetch("/gift-cards", {
        method: "POST",
        body: JSON.stringify({
          code: code.trim(),
          initialValue: value,
          ...(selectedCustomer && { customerId: selectedCustomer.id }),
          ...(expiryDate && { expiryDate: new Date(expiryDate).toISOString() }),
        }),
      });
      await onIssued();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not issue this gift card.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Issue gift card" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Code</span>
          <input
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="input"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Initial value</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={initialValue}
            onChange={(e) => setInitialValue(e.target.value)}
            className="input"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Customer (optional)</span>
          <CustomerSelect
            selected={selectedCustomer}
            onSelect={setSelectedCustomer}
            placeholder="No customer - search to add one..."
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Expiry date (optional)</span>
          <input
            type="date"
            value={expiryDate}
            onChange={(e) => setExpiryDate(e.target.value)}
            className="input"
          />
        </label>

        {error && (
          <p className="banner-error">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={isSubmitting} className="btn-primary">
            {isSubmitting ? "Issuing..." : "Issue gift card"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
