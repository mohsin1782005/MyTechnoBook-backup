"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Undo2,
  PlusCircle,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  XCircle,
  PackageCheck,
  ShieldAlert,
  ArrowLeft,
  Search,
  Minus,
  Printer,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import { formatCurrency } from "@/lib/currency";
import type {
  Branch,
  OrderWithItems,
  PaginatedOrders,
  ReturnStatus,
  ReturnWithItems,
} from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import DashboardLayout from "@/components/DashboardLayout";

const STATUS_LABELS: Record<"" | ReturnStatus, string> = {
  "": "All statuses",
  PENDING: "Pending",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  COMPLETED: "Completed",
};

// UI-HIGH-08: standardized categories so return reasons are analyzable data,
// not freeform text - "Other" still allows a specific note via the reason
// input, which the schema has room for (Return.reason is a single string,
// no separate category column, so "Category: note" is stored as one value
// rather than needing a schema change).
const RETURN_REASONS = ["Defective", "Wrong Item", "Changed Mind", "Damaged", "Other"] as const;

function statusBadgeClass(status: ReturnStatus) {
  switch (status) {
    case "PENDING":
      return "badge-warning";
    case "APPROVED":
      return "badge-neutral";
    case "REJECTED":
      return "badge-error";
    case "COMPLETED":
      return "badge-success";
  }
}

export default function ReturnsPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [status, setStatus] = useState<"" | ReturnStatus>("");

  const [returns, setReturns] = useState<ReturnWithItems[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // UI-CRIT-04: one shared printable-doc block, target swapped before print.
  const [printTarget, setPrintTarget] = useState<ReturnWithItems | null>(null);
  function handlePrintReturn(r: ReturnWithItems) {
    setPrintTarget(r);
    setTimeout(() => window.print(), 50);
  }

  const isPinned = Boolean(session?.user.branchId);
  const canChooseBranch = !isPinned;

  const loadBranches = useCallback(async () => {
    try {
      setBranches(await apiFetch<Branch[]>("/branches"));
    } catch {
      // Non-fatal: the list still works, just without a branch filter.
    } finally {
      setBranchesLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    (async () => {
      await loadBranches();
    })();
  }, [session, loadBranches]);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (branchId) params.set("branchId", branchId);
      if (status) params.set("status", status);
      const qs = params.toString();
      setReturns(await apiFetch<ReturnWithItems[]>(`/returns${qs ? `?${qs}` : ""}`));
      setError(null);
    } catch {
      setError("Could not load returns.");
    } finally {
      setIsLoading(false);
    }
  }, [branchId, status]);

  useEffect(() => {
    if (!session || !branchesLoaded) return;
    (async () => {
      await load();
    })();
  }, [session, branchesLoaded, load]);

  async function handleAction(id: string, action: "approve" | "reject" | "complete") {
    setActioningId(id);
    setActionError(null);
    try {
      await apiFetch(`/returns/${id}/${action}`, { method: "POST" });
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "That action could not be completed.");
    } finally {
      setActioningId(null);
    }
  }

  if (!session) return null;

  if (session.user.role !== "ADMIN" && session.user.role !== "MANAGER") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-error-bg">
          <ShieldAlert className="h-7 w-7 text-error" />
        </div>
        <h1 className="text-xl font-semibold text-navy">Restricted area</h1>
        <p className="max-w-sm text-center text-sm text-muted-text">
          Only an admin or branch manager can view returns.
        </p>
        <button
          onClick={() => router.push(dashboardPathForRole(session.user.role))}
          className="btn-secondary"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to your dashboard
        </button>
      </div>
    );
  }

  return (
    <DashboardLayout session={session}>
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
              <Undo2 className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-navy">Returns</h1>
              <p className="text-sm text-muted-text">
                {isPinned ? "Returns for your branch" : "All branches"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setIsCreateOpen(true)} className="btn-primary">
              <PlusCircle className="h-4 w-4" />
              New Return
            </button>
          </div>
        </div>

        <div className="card flex flex-wrap items-end gap-4 p-5">
          {canChooseBranch && (
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-dark-text">Branch</span>
              <select
                value={branchId}
                onChange={(e) => {
                  setIsLoading(true);
                  setBranchId(e.target.value);
                }}
                className="input"
              >
                <option value="">All branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Status</span>
            <select
              value={status}
              onChange={(e) => {
                setIsLoading(true);
                setStatus(e.target.value as "" | ReturnStatus);
              }}
              className="input"
            >
              {(Object.keys(STATUS_LABELS) as ("" | ReturnStatus)[]).map((s) => (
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
        {actionError && (
          <p className="banner-error">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {actionError}
          </p>
        )}

        <div className="card overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-navy text-xs uppercase tracking-wide text-white">
              <tr>
                <th className="w-8 px-4 py-3" />
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Branch</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={8} className="px-4 py-8">
                    <Spinner label="Loading returns..." />
                  </td>
                </tr>
              )}
              {!isLoading && !error && returns.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted-text">
                    No returns found.
                  </td>
                </tr>
              )}
              {!isLoading &&
                returns.map((r, i) => {
                  const isOpen = expanded === r.id;
                  const itemCount = r.items.reduce((s, it) => s + it.quantity, 0);
                  return (
                    <Fragment key={r.id}>
                      <tr
                        onClick={() => setExpanded(isOpen ? null : r.id)}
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
                        <td className="px-4 py-3 font-medium text-dark-text">
                          #{r.orderId.slice(0, 8)}
                        </td>
                        <td className="px-4 py-3 text-muted-text">{r.branch?.name ?? "—"}</td>
                        <td className="px-4 py-3 text-muted-text">{r.reason}</td>
                        <td className="px-4 py-3 text-right font-medium text-navy">
                          {formatCurrency(r.totalAmount)}
                        </td>
                        <td className="px-4 py-3">
                          <span className={statusBadgeClass(r.status)}>{r.status}</span>
                        </td>
                        <td className="px-4 py-3 text-muted-text">
                          {new Date(r.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePrintReturn(r);
                              }}
                              className="btn-secondary !px-2 !py-1 text-xs"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              Print
                            </button>
                            {r.status === "PENDING" && (
                              <>
                                <button
                                  disabled={actioningId === r.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(r.id, "approve");
                                  }}
                                  className="btn-secondary !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Approve
                                </button>
                                <button
                                  disabled={actioningId === r.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(r.id, "reject");
                                  }}
                                  className="btn-danger !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Reject
                                </button>
                              </>
                            )}
                            {r.status === "APPROVED" && (
                              <>
                                <button
                                  disabled={actioningId === r.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(r.id, "complete");
                                  }}
                                  className="btn-secondary !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <PackageCheck className="h-3.5 w-3.5" />
                                  Complete
                                </button>
                                <button
                                  disabled={actioningId === r.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(r.id, "reject");
                                  }}
                                  className="btn-danger !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Reject
                                </button>
                              </>
                            )}
                            {(r.status === "REJECTED" || r.status === "COMPLETED") && (
                              <span className="text-muted-text">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="border-t border-zinc-100 bg-light-grey/40">
                          <td />
                          <td colSpan={7} className="px-4 py-3">
                            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-text">
                              Line items{itemCount ? ` (${itemCount} units)` : ""}
                            </p>
                            <div className="flex flex-col gap-1">
                              {r.items.map((it) => (
                                <div
                                  key={it.id}
                                  className="flex items-center justify-between text-sm"
                                >
                                  <span className="text-dark-text">
                                    {it.product?.name ?? "Unknown product"}{" "}
                                    <span className="text-muted-text">
                                      ×{it.quantity} @ {formatCurrency(it.unitPrice)}
                                    </span>
                                    {it.restocked && (
                                      <span className="badge-success ml-2">Restocked</span>
                                    )}
                                  </span>
                                  <span className="text-dark-text">
                                    {formatCurrency(it.subtotal)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
            </tbody>
          </table>
        </div>

        {isCreateOpen && (
          <CreateReturnModal
            branchId={branchId}
            onClose={() => setIsCreateOpen(false)}
            onCreated={async () => {
              setIsCreateOpen(false);
              await load();
            }}
          />
        )}

        {/* UI-CRIT-04: print-only, see globals.css's .printable-doc rule. */}
        {printTarget && (
          <div className="printable-doc" style={{ display: "none" }}>
            <p className="doc-title">Return</p>
            <p className="doc-subtitle">
              {new Date(printTarget.createdAt).toLocaleDateString()} · {printTarget.status}
            </p>
            <div className="doc-meta">
              <span>Order: #{printTarget.orderId.slice(0, 8)}</span>
              <span>Branch: {printTarget.branch?.name ?? "—"}</span>
              <span>Reason: {printTarget.reason}</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Unit price</th>
                  <th>Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {printTarget.items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.product?.name ?? "Unknown product"}</td>
                    <td>{it.quantity}</td>
                    <td>{formatCurrency(it.unitPrice)}</td>
                    <td>{formatCurrency(it.subtotal)}</td>
                  </tr>
                ))}
                <tr className="doc-total-row">
                  <td colSpan={3}>Total refunded</td>
                  <td>{formatCurrency(printTarget.totalAmount)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

function CreateReturnModal({
  branchId,
  onClose,
  onCreated,
}: {
  branchId: string;
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [orders, setOrders] = useState<OrderWithItems[]>([]);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [selectedOrder, setSelectedOrder] = useState<OrderWithItems | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [reasonCategory, setReasonCategory] = useState<(typeof RETURN_REASONS)[number] | "">("");
  const [reasonNote, setReasonNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        // Recent completed orders only - a return can't be raised against anything else,
        // and the last 30 days covers the realistic window a return gets processed in.
        const to = new Date();
        const from = new Date(to);
        from.setDate(from.getDate() - 30);
        const params = new URLSearchParams({
          fromDate: from.toISOString(),
          toDate: to.toISOString(),
          pageSize: "100",
        });
        if (branchId) params.set("branchId", branchId);
        // GET /orders now returns a {data,total,page,pageSize} envelope (UI-HIGH-01).
        const result = await apiFetch<PaginatedOrders>(`/orders?${params.toString()}`);
        setOrders(result.data.filter((o) => o.status === "COMPLETED"));
        setOrdersError(null);
      } catch {
        setOrdersError("Could not load recent orders.");
      } finally {
        setOrdersLoaded(true);
      }
    })();
    // branchId is the list filter at the moment this modal opened - the modal is
    // remounted fresh each time it opens (isCreateOpen toggles), so it never changes
    // mid-lifetime and doesn't need to be watched here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function selectOrder(order: OrderWithItems) {
    setSelectedOrder(order);
    setQuantities({});
    setError(null);
  }

  function updateQuantity(productId: string, purchasedQuantity: number, value: number) {
    const clamped = Math.max(0, Math.min(purchasedQuantity, value));
    setQuantities((prev) => ({ ...prev, [productId]: clamped }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!selectedOrder) return;

    if (!reasonCategory) {
      setError("Select a reason.");
      return;
    }
    if (reasonCategory === "Other" && !reasonNote.trim()) {
      setError("Add a note describing the reason.");
      return;
    }

    const items = Object.entries(quantities)
      .filter(([, qty]) => qty > 0)
      .map(([productId, quantity]) => ({ productId, quantity }));

    if (items.length === 0) {
      setError("Enter a quantity to return for at least one item.");
      return;
    }

    const reason = reasonNote.trim() ? `${reasonCategory}: ${reasonNote.trim()}` : reasonCategory;

    setIsSubmitting(true);
    try {
      await apiFetch("/returns", {
        method: "POST",
        body: JSON.stringify({ orderId: selectedOrder.id, reason, items }),
      });
      await onCreated();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create this return.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const query = search.trim().toLowerCase();
  const visibleOrders = query
    ? orders.filter(
        (o) =>
          o.id.toLowerCase().includes(query) ||
          o.items?.some((it) => it.product?.name.toLowerCase().includes(query)),
      )
    : orders;

  return (
    <Modal title="New Return" onClose={onClose}>
      {!selectedOrder ? (
        <div className="flex flex-col gap-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by order ID or product name..."
              className="input w-full pl-9"
            />
          </div>

          {ordersError && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {ordersError}
            </p>
          )}

          <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-200">
            {!ordersLoaded && (
              <div className="px-4 py-6">
                <Spinner label="Loading recent orders..." />
              </div>
            )}
            {ordersLoaded && visibleOrders.length === 0 && (
              <div className="px-4 py-8 text-center text-sm text-muted-text">
                No completed orders found in the last 30 days.
              </div>
            )}
            {ordersLoaded &&
              visibleOrders.map((o, i) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => selectOrder(o)}
                  className={`flex w-full items-center justify-between border-t border-zinc-100 px-4 py-3 text-left text-sm transition-colors duration-150 first:border-t-0 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/40" : "bg-white"
                  }`}
                >
                  <div>
                    <p className="font-medium text-dark-text">#{o.id.slice(0, 8)}</p>
                    <p className="text-xs text-muted-text">
                      {new Date(o.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <span className="font-medium text-navy">{formatCurrency(o.totalAmount)}</span>
                </button>
              ))}
          </div>

          <div className="flex justify-end">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex items-center justify-between rounded-lg bg-light-grey px-4 py-2">
            <div>
              <p className="text-sm font-medium text-dark-text">
                Order #{selectedOrder.id.slice(0, 8)}
              </p>
              <p className="text-xs text-muted-text">
                {new Date(selectedOrder.createdAt).toLocaleString()}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedOrder(null)}
              className="text-sm text-teal transition-colors duration-150 hover:text-teal-dark"
            >
              Change order
            </button>
          </div>

          <div className="flex flex-col gap-2">
            {(selectedOrder.items ?? []).map((it) => (
              <div
                key={it.id}
                className="flex items-center gap-3 rounded-lg border border-zinc-100 bg-white px-3 py-2"
              >
                <span className="flex-1 truncate text-sm text-dark-text">
                  {it.product?.name ?? "Unknown product"}{" "}
                  <span className="text-muted-text">(purchased ×{it.quantity})</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateQuantity(
                      it.product!.id,
                      it.quantity,
                      (quantities[it.product!.id] ?? 0) - 1,
                    )
                  }
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 text-muted-text transition-colors duration-150 hover:bg-light-grey"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="number"
                  min={0}
                  max={it.quantity}
                  value={quantities[it.product!.id] ?? 0}
                  onChange={(e) =>
                    updateQuantity(it.product!.id, it.quantity, Number(e.target.value) || 0)
                  }
                  className="input w-16 !py-1 text-center text-sm"
                  aria-label={`Quantity to return for ${it.product?.name ?? "product"}`}
                />
              </div>
            ))}
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Reason</span>
            <select
              value={reasonCategory}
              onChange={(e) => setReasonCategory(e.target.value as (typeof RETURN_REASONS)[number])}
              className="input"
            >
              <option value="">Select a reason...</option>
              {RETURN_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">
              Notes {reasonCategory === "Other" ? "(required)" : "(optional)"}
            </span>
            <input
              value={reasonNote}
              onChange={(e) => setReasonNote(e.target.value)}
              className="input"
              placeholder={reasonCategory === "Other" ? "Describe the reason" : "Any extra detail"}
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
              {isSubmitting ? "Creating..." : "Create return"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
