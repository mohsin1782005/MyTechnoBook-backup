"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ClipboardList,
  PlusCircle,
  AlertCircle,
  Search,
  ChevronDown,
  ChevronRight,
  Send,
  PackageCheck,
  XCircle,
  ShieldAlert,
  ArrowLeft,
  Trash2,
  Printer,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import { formatCurrency } from "@/lib/currency";
import type {
  Branch,
  PaginatedProducts,
  Product,
  PurchaseOrderStatus,
  PurchaseOrderWithItems,
  Supplier,
} from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import DashboardLayout from "@/components/DashboardLayout";
import SupplierSelect from "@/components/SupplierSelect";

interface CartLine {
  product: Product;
  quantity: number;
  // Section 4.5: raw input string, not a number - "" is a genuinely blank/
  // unknown cost, not zero. Resolved to a number (or omitted) on submit.
  unitCost: string;
}

const STATUS_LABELS: Record<"" | PurchaseOrderStatus, string> = {
  "": "All statuses",
  DRAFT: "Draft",
  SENT: "Sent",
  RECEIVED: "Received",
  CANCELLED: "Cancelled",
};

function statusBadgeClass(status: PurchaseOrderStatus) {
  switch (status) {
    case "DRAFT":
      return "badge-neutral";
    case "SENT":
      return "badge-warning";
    case "RECEIVED":
      return "badge-success";
    case "CANCELLED":
      return "badge-error";
  }
}

export default function PurchaseOrdersPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [status, setStatus] = useState<"" | PurchaseOrderStatus>("");

  const [orders, setOrders] = useState<PurchaseOrderWithItems[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  // Section 4.5: only opened when the PO actually has a line still missing
  // a cost - otherwise Receive behaves exactly as before, no extra click.
  const [receivingPO, setReceivingPO] = useState<PurchaseOrderWithItems | null>(null);

  // UI-CRIT-04: one shared printable-doc block rather than one hidden block
  // per row - the target just swaps before window.print() fires.
  const [printTarget, setPrintTarget] = useState<PurchaseOrderWithItems | null>(null);
  function handlePrintPO(po: PurchaseOrderWithItems) {
    setPrintTarget(po);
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
      setOrders(await apiFetch<PurchaseOrderWithItems[]>(`/purchase-orders${qs ? `?${qs}` : ""}`));
      setError(null);
    } catch {
      setError("Could not load purchase orders.");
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

  async function handleAction(id: string, action: "send" | "receive" | "cancel") {
    setActioningId(id);
    setActionError(null);
    try {
      await apiFetch(`/purchase-orders/${id}/${action}`, { method: "POST" });
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "That action could not be completed.");
    } finally {
      setActioningId(null);
    }
  }

  // Section 4.5: a line left without a cost at creation must be resolved
  // before it can be received - if any is still missing, collect it first
  // instead of letting the plain receive call 400.
  function handleReceiveClick(po: PurchaseOrderWithItems) {
    const missing = po.items.some((it) => it.unitCost == null);
    if (missing) {
      setReceivingPO(po);
    } else {
      handleAction(po.id, "receive");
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
          Only an admin or branch manager can view purchase orders.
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
              <ClipboardList className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-navy">Purchase Orders</h1>
              <p className="text-sm text-muted-text">
                {isPinned ? "Purchase orders for your branch" : "All branches"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setIsCreateOpen(true)} className="btn-primary">
              <PlusCircle className="h-4 w-4" />
              New Purchase Order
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
                setStatus(e.target.value as "" | PurchaseOrderStatus);
              }}
              className="input"
            >
              {(Object.keys(STATUS_LABELS) as ("" | PurchaseOrderStatus)[]).map((s) => (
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
                <th className="px-4 py-3">PO #</th>
                <th className="px-4 py-3">Supplier</th>
                <th className="px-4 py-3">Branch</th>
                <th className="px-4 py-3">Items</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={9} className="px-4 py-8">
                    <Spinner label="Loading purchase orders..." />
                  </td>
                </tr>
              )}
              {!isLoading && !error && orders.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-muted-text">
                    No purchase orders found.
                  </td>
                </tr>
              )}
              {!isLoading &&
                orders.map((po, i) => {
                  const isOpen = expanded === po.id;
                  const itemCount = po.items.reduce((s, it) => s + it.quantity, 0);
                  // Section 4.5: a DRAFT/SENT PO's totalAmount can still be
                  // partial if some line has no cost yet - flag that here so
                  // it's never misread as final. Never true once RECEIVED,
                  // since receiving resolves every line's cost.
                  const hasUnresolvedCost = po.items.some((it) => it.unitCost == null);
                  return (
                    <Fragment key={po.id}>
                      <tr
                        onClick={() => setExpanded(isOpen ? null : po.id)}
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
                          {po.poNumber ?? `#${po.id.slice(0, 8)}`}
                        </td>
                        <td className="px-4 py-3 font-medium text-dark-text">
                          {po.supplier?.name ?? "Unknown supplier"}
                        </td>
                        <td className="px-4 py-3 text-muted-text">{po.branch?.name ?? "—"}</td>
                        <td className="px-4 py-3 text-muted-text">{itemCount}</td>
                        <td className="px-4 py-3 text-right font-medium text-navy">
                          {formatCurrency(po.totalAmount)}
                          {hasUnresolvedCost && (
                            <span
                              className="ml-1 text-xs font-normal text-muted-text"
                              title="Some lines have no cost yet - this total will change once they're resolved at receive time."
                            >
                              (partial)
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className={statusBadgeClass(po.status)}>{po.status}</span>
                        </td>
                        <td className="px-4 py-3 text-muted-text">
                          {new Date(po.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePrintPO(po);
                              }}
                              className="btn-secondary !px-2 !py-1 text-xs"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              Print
                            </button>
                            {po.status === "DRAFT" && (
                              <>
                                <button
                                  disabled={actioningId === po.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(po.id, "send");
                                  }}
                                  className="btn-secondary !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <Send className="h-3.5 w-3.5" />
                                  Send
                                </button>
                                <button
                                  disabled={actioningId === po.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(po.id, "cancel");
                                  }}
                                  className="btn-danger !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Cancel
                                </button>
                              </>
                            )}
                            {po.status === "SENT" && (
                              <>
                                <button
                                  disabled={actioningId === po.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleReceiveClick(po);
                                  }}
                                  className="btn-secondary !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <PackageCheck className="h-3.5 w-3.5" />
                                  Receive
                                </button>
                                <button
                                  disabled={actioningId === po.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(po.id, "cancel");
                                  }}
                                  className="btn-danger !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Cancel
                                </button>
                              </>
                            )}
                            {(po.status === "RECEIVED" || po.status === "CANCELLED") && (
                              <span className="text-muted-text">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="border-t border-zinc-100 bg-light-grey/40">
                          <td />
                          <td colSpan={8} className="px-4 py-3">
                            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-text">
                              Line items
                            </p>
                            <div className="flex flex-col gap-1">
                              {po.items.map((it) => (
                                <div
                                  key={it.id}
                                  className="flex items-center justify-between text-sm"
                                >
                                  <span className="text-dark-text">
                                    {it.product?.name ?? "Unknown product"}{" "}
                                    <span className="text-muted-text">
                                      ×{it.quantity} @{" "}
                                      {it.unitCost != null ? (
                                        formatCurrency(it.unitCost)
                                      ) : (
                                        <span className="badge-warning !py-0 text-xs">
                                          Cost not set
                                        </span>
                                      )}
                                    </span>
                                  </span>
                                  <span className="text-dark-text">
                                    {it.subtotal != null ? formatCurrency(it.subtotal) : "—"}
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
          <CreatePurchaseOrderModal
            defaultBranchId={session.user.branchId ?? branches[0]?.id ?? ""}
            branches={branches}
            canChooseBranch={canChooseBranch}
            onClose={() => setIsCreateOpen(false)}
            onCreated={async () => {
              setIsCreateOpen(false);
              await load();
            }}
          />
        )}

        {receivingPO && (
          <ReceiveCostsModal
            po={receivingPO}
            onClose={() => setReceivingPO(null)}
            onReceived={async () => {
              setReceivingPO(null);
              await load();
            }}
          />
        )}

        {/* UI-CRIT-04: print-only, see globals.css's .printable-doc rule. */}
        {printTarget && (
          <div className="printable-doc" style={{ display: "none" }}>
            <p className="doc-title">
              Purchase Order {printTarget.poNumber ?? `#${printTarget.id.slice(0, 8)}`}
            </p>
            <p className="doc-subtitle">
              {new Date(printTarget.createdAt).toLocaleDateString()} · {printTarget.status}
            </p>
            <div className="doc-meta">
              <span>Supplier: {printTarget.supplier?.name ?? "Unknown supplier"}</span>
              <span>Branch: {printTarget.branch?.name ?? "—"}</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Unit cost</th>
                  <th>Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {printTarget.items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.product?.name ?? "Unknown product"}</td>
                    <td>{it.quantity}</td>
                    <td>{it.unitCost != null ? formatCurrency(it.unitCost) : "Not set"}</td>
                    <td>{it.subtotal != null ? formatCurrency(it.subtotal) : "—"}</td>
                  </tr>
                ))}
                <tr className="doc-total-row">
                  <td colSpan={3}>Total</td>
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

// Section 4.5: only shown when receiving a PO that has at least one line
// still missing a cost - collects just those lines, then retries receive
// with costOverrides. Lines that already had a cost are untouched/not shown.
function ReceiveCostsModal({
  po,
  onClose,
  onReceived,
}: {
  po: PurchaseOrderWithItems;
  onClose: () => void;
  onReceived: () => Promise<void>;
}) {
  const missingItems = po.items.filter((it) => it.unitCost == null);
  const [costs, setCosts] = useState<Record<string, string>>(() =>
    Object.fromEntries(missingItems.map((it) => [it.id, ""])),
  );
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const entries = Object.entries(costs);
    if (entries.some(([, v]) => v.trim() === "" || Number(v) < 0 || Number.isNaN(Number(v)))) {
      setError("Enter a valid cost (0 or more) for every line.");
      return;
    }
    setIsSubmitting(true);
    try {
      await apiFetch(`/purchase-orders/${po.id}/receive`, {
        method: "POST",
        body: JSON.stringify({
          costOverrides: entries.map(([itemId, unitCost]) => ({
            itemId,
            unitCost: Number(unitCost),
          })),
        }),
      });
      await onReceived();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not receive this purchase order.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Enter missing costs to receive" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <p className="text-sm text-muted-text">
          These lines had no cost entered when this order was created. Enter a cost for each
          before it can be received - inventory value and the supplier ledger both depend on it.
        </p>
        <div className="flex flex-col gap-2">
          {missingItems.map((it, i) => (
            <label key={it.id} className="flex items-center justify-between gap-3">
              <span className="min-w-0 flex-1 truncate text-sm text-dark-text">
                {it.product?.name ?? "Unknown product"}{" "}
                <span className="text-muted-text">×{it.quantity}</span>
              </span>
              <input
                type="number"
                min={0}
                step="0.01"
                autoFocus={i === 0}
                value={costs[it.id]}
                onChange={(e) => setCosts((prev) => ({ ...prev, [it.id]: e.target.value }))}
                className="input w-28 !py-1 text-right text-sm"
                aria-label={`Unit cost for ${it.product?.name ?? "product"}`}
              />
            </label>
          ))}
        </div>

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
            {isSubmitting ? "Receiving..." : "Receive purchase order"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CreatePurchaseOrderModal({
  defaultBranchId,
  branches,
  canChooseBranch,
  onClose,
  onCreated,
}: {
  defaultBranchId: string;
  branches: Branch[];
  canChooseBranch: boolean;
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  // Section 4.4: SupplierSelect fetches/searches its own supplier list now -
  // no page-level fetch needed just to feed a <select>.
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [branchId, setBranchId] = useState(defaultBranchId);

  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function fetchResults(query: string) {
    if (!query.trim()) {
      setResults([]);
      return;
    }
    const requestId = ++requestIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsSearching(true);
    try {
      const result = await apiFetch<PaginatedProducts>(
        `/products?search=${encodeURIComponent(query)}&pageSize=8`,
        { signal: controller.signal },
      );
      if (requestId !== requestIdRef.current) return;
      setResults(result.data);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
    } finally {
      if (requestId === requestIdRef.current) setIsSearching(false);
    }
  }

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      fetchResults(search);
    }, 300);
    return () => clearTimeout(timeoutId);
  }, [search]);

  function addToCart(product: Product) {
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        return prev.map((l) =>
          l.product.id === product.id ? { ...l, quantity: l.quantity + 1 } : l,
        );
      }
      // Section 4.5: cost is optional now - pre-fill with the product's
      // last-known cost as a starting guess if one exists, otherwise leave
      // it genuinely blank rather than defaulting to the sale price (cost
      // isn't price, and forcing a guess defeats the point of this being
      // optional).
      const knownCost = Number(product.costPrice);
      return [
        ...prev,
        { product, quantity: 1, unitCost: knownCost > 0 ? String(knownCost) : "" },
      ];
    });
    setSearch("");
    setResults([]);
  }

  function updateQuantity(productId: string, quantity: number) {
    setCart((prev) =>
      prev.map((l) => (l.product.id === productId ? { ...l, quantity } : l)),
    );
  }

  function updateCost(productId: string, unitCost: string) {
    setCart((prev) =>
      prev.map((l) => (l.product.id === productId ? { ...l, unitCost } : l)),
    );
  }

  function removeLine(productId: string) {
    setCart((prev) => prev.filter((l) => l.product.id !== productId));
  }

  // Blank lines count as 0 toward this running total - it's a "so far"
  // figure, not a promise every line is costed (see the banner in the JSX).
  const cartTotal = cart.reduce((sum, l) => sum + l.quantity * (Number(l.unitCost) || 0), 0);
  const hasBlankCost = cart.some((l) => l.unitCost.trim() === "");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!selectedSupplier) {
      setError("Select a supplier.");
      return;
    }
    if (!branchId) {
      setError("Select a branch.");
      return;
    }
    if (cart.length === 0) {
      setError("Add at least one product.");
      return;
    }
    if (cart.some((l) => l.quantity <= 0)) {
      setError("Every line needs a quantity greater than zero.");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch("/purchase-orders", {
        method: "POST",
        body: JSON.stringify({
          branchId,
          supplierId: selectedSupplier.id,
          items: cart.map((l) => ({
            productId: l.product.id,
            quantity: l.quantity,
            ...(l.unitCost.trim() !== "" && { unitCost: Number(l.unitCost) }),
          })),
        }),
      });
      await onCreated();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create this purchase order.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="New Purchase Order" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Supplier</span>
            <SupplierSelect selected={selectedSupplier} onSelect={setSelectedSupplier} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Branch</span>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="input"
              disabled={!canChooseBranch}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search a product to add..."
            className="input w-full pl-9"
          />
          {(isSearching || results.length > 0) && (
            <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-lg">
              {isSearching && (
                <div className="px-4 py-3">
                  <Spinner label="Searching..." />
                </div>
              )}
              {!isSearching &&
                results.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addToCart(p)}
                    className="flex w-full items-center justify-between border-t border-zinc-100 px-4 py-2 text-left text-sm transition-colors duration-150 first:border-t-0 hover:bg-light-grey"
                  >
                    <span className="text-dark-text">{p.name}</span>
                    <span className="text-muted-text">{formatCurrency(p.unitPrice)}</span>
                  </button>
                ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2">
          {cart.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-text">
              No products added yet.
            </p>
          ) : (
            cart.map((line) => (
              <div
                key={line.product.id}
                className="flex items-center gap-3 rounded-lg border border-zinc-100 bg-light-grey/40 px-3 py-2"
              >
                <span className="flex-1 truncate text-sm text-dark-text">
                  {line.product.name}
                </span>
                <input
                  type="number"
                  min={1}
                  value={line.quantity}
                  onChange={(e) => updateQuantity(line.product.id, Number(e.target.value) || 0)}
                  className="input w-16 !py-1 text-center text-sm"
                  aria-label={`Quantity for ${line.product.name}`}
                />
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={line.unitCost}
                  onChange={(e) => updateCost(line.product.id, e.target.value)}
                  placeholder="Cost unknown"
                  className="input w-28 !py-1 text-right text-sm"
                  aria-label={`Unit cost for ${line.product.name}`}
                />
                <span className="w-20 text-right text-sm font-medium text-navy">
                  {line.unitCost.trim() === ""
                    ? "—"
                    : formatCurrency(line.quantity * Number(line.unitCost))}
                </span>
                <button
                  type="button"
                  onClick={() => removeLine(line.product.id)}
                  className="text-muted-text transition-colors duration-150 hover:text-error"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>

        {cart.length > 0 && (
          <div className="flex items-center justify-between border-t border-zinc-200 pt-3">
            <span className="text-sm font-medium text-dark-text">
              {hasBlankCost ? "Total so far" : "Total"}
            </span>
            <span className="text-lg font-bold text-navy">{formatCurrency(cartTotal)}</span>
          </div>
        )}

        {hasBlankCost && (
          <p className="banner-warning">
            <AlertCircle className="h-4 w-4 shrink-0" />
            Some lines have no cost yet - that&apos;s fine to save as a draft, but every line
            will need a cost before this order can be received.
          </p>
        )}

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
            {isSubmitting ? "Creating..." : "Create purchase order (draft)"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
