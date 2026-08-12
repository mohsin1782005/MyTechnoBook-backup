"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Boxes,
  Search,
  SlidersHorizontal,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Store,
  Wallet,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/currency";
import type { StoredSession } from "@/lib/auth";
import type {
  Branch,
  InventoryRow,
  InventoryValuation,
  MovementType,
  PaginatedInventory,
} from "@/lib/types";
import Spinner from "@/components/Spinner";
import DashboardLayout from "@/components/DashboardLayout";
import Modal from "@/components/Modal";

const LOW_STOCK_THRESHOLD = 10;

/** Only the types that make sense as a manual correction from this screen. Sales,
 *  returns and transfers are written by their own flows, not adjusted by hand. */
const ADJUSTMENT_TYPES: { value: MovementType; label: string }[] = [
  { value: "ADJUSTMENT", label: "Adjustment (stock count correction)" },
  { value: "PURCHASE", label: "Purchase (stock received)" },
  { value: "RETURN", label: "Return (stock coming back)" },
];

export default function InventoryByBranchPage() {
  const session = useRequireSession();
  if (!session) return null;
  return (
    <DashboardLayout session={session}>
      <InventoryByBranchContent session={session} />
    </DashboardLayout>
  );
}

// Section 7: pulled out so POS's "Inventory" popup can render this exact
// screen inside a Modal instead of navigating away. Its own per-row
// AdjustStockModal ends up nested inside that popup (modal-in-modal) -
// accepted tradeoff, works the same way Order History's Void modal already
// stacks inside its popup.
export function InventoryByBranchContent({ session }: { session: StoredSession }) {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchId, setBranchId] = useState("");

  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adjustRow, setAdjustRow] = useState<InventoryRow | null>(null);

  // UI-CRIT-06: inventory valuation report, whole-branch (not paged/searched
  // like the table below it) - loaded separately whenever the branch changes.
  const [valuation, setValuation] = useState<InventoryValuation | null>(null);
  const [valuationError, setValuationError] = useState(false);
  const [showValuationBreakdown, setShowValuationBreakdown] = useState(false);

  // Same out-of-order guard as Product Catalog and POS search.
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const assignedBranchId = session.user.branchId ?? null;
  const isPinned = Boolean(assignedBranchId);
  const canAdjust = session.user.role === "ADMIN" || session.user.role === "MANAGER";

  const loadBranches = useCallback(async () => {
    try {
      const data = await apiFetch<Branch[]>("/branches");
      setBranches(data);
      const preferred =
        assignedBranchId && data.some((b) => b.id === assignedBranchId)
          ? assignedBranchId
          : (data[0]?.id ?? "");
      setBranchId(preferred);
    } catch {
      setError("Could not load branches.");
    } finally {
      setBranchesLoaded(true);
    }
  }, [assignedBranchId]);

  useEffect(() => {
    (async () => {
      await loadBranches();
    })();
  }, [loadBranches]);

  const load = useCallback(
    async (query: string, pageToFetch: number, branch: string) => {
      if (!branch) {
        setIsLoading(false);
        return;
      }
      const requestId = ++requestIdRef.current;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const params = new URLSearchParams({ page: String(pageToFetch) });
        if (query) params.set("search", query);

        const result = await apiFetch<PaginatedInventory>(
          `/inventory/branch/${branch}?${params.toString()}`,
          { signal: controller.signal },
        );
        if (requestId !== requestIdRef.current) return;
        setRows(result.data);
        setTotal(result.total);
        setPageSize(result.pageSize);
        setError(null);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        if (requestId !== requestIdRef.current) return;
        setError("Could not load inventory.");
      } finally {
        if (requestId === requestIdRef.current) setIsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!branchesLoaded) return;
    (async () => {
      await load(search, page, branchId);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchesLoaded, branchId, page, load]);

  useEffect(() => {
    if (!branchesLoaded || !branchId) return;
    (async () => {
      try {
        setValuation(await apiFetch<InventoryValuation>(`/inventory/${branchId}/valuation`));
        setValuationError(false);
      } catch {
        // Never let this render as "$0 inventory" - that's a false all-clear,
        // same principle as the low-stock panel's own error handling elsewhere.
        setValuationError(true);
      }
    })();
  }, [branchesLoaded, branchId]);

  // Debounced live search, resetting to page 1.
  const skipNextDebounce = useRef(true);
  useEffect(() => {
    if (skipNextDebounce.current) {
      skipNextDebounce.current = false;
      return;
    }
    const timeoutId = setTimeout(() => {
      setIsLoading(true);
      setPage(1);
      load(search, 1, branchId);
    }, 300);
    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const branchName = branches.find((b) => b.id === branchId)?.name ?? "—";

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <Boxes className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Inventory by Branch</h1>
            <p className="text-sm text-muted-text">Stock on hand at {branchName}</p>
          </div>
        </div>
      </div>

      <div className="card flex flex-wrap items-end gap-4 p-5">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Branch</span>
          {isPinned ? (
            <span className="inline-flex items-center gap-2 rounded-md bg-light-grey px-3 py-2 text-sm font-medium text-navy">
              <Store className="h-4 w-4 text-teal" />
              {branchName}
            </span>
          ) : (
            <select
              value={branchId}
              onChange={(e) => {
                setIsLoading(true);
                setPage(1);
                setBranchId(e.target.value);
              }}
              className="input"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </label>

        <label className="flex min-w-64 flex-1 flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Search</span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Product name..."
              className="input w-full pl-9"
            />
          </div>
        </label>
      </div>

      {error && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}
      {notice && (
        <p className="banner-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </p>
      )}

      {/* UI-CRIT-06: inventory valuation report for this branch. */}
      {branchId && (
        <div className="card p-5">
          {valuationError ? (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              Could not load inventory valuation - the total below may be wrong or missing.
            </p>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowValuationBreakdown((v) => !v)}
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal/10 text-teal">
                    <Wallet className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-sm text-muted-text">Total inventory value</span>
                    <span className="block text-xl font-bold text-navy">
                      {valuation ? formatCurrency(valuation.totalValue) : "—"}
                    </span>
                  </span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-muted-text transition-transform duration-150 ${
                    showValuationBreakdown ? "rotate-180" : ""
                  }`}
                />
              </button>
              {showValuationBreakdown && valuation && (
                <div className="mt-4 max-h-64 overflow-y-auto border-t border-zinc-100 pt-3">
                  {valuation.items.length === 0 ? (
                    <p className="px-1 py-2 text-sm text-muted-text">No stock on hand to value.</p>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead className="text-xs uppercase tracking-wide text-muted-text">
                        <tr>
                          <th className="px-1 py-2">Product</th>
                          <th className="px-1 py-2 text-right">On hand</th>
                          <th className="px-1 py-2 text-right">Cost</th>
                          <th className="px-1 py-2 text-right">Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {valuation.items.map((item, i) => (
                          <tr
                            key={item.productId}
                            className={i % 2 === 1 ? "bg-light-grey/40" : ""}
                          >
                            <td className="px-1 py-1.5 text-dark-text">{item.name}</td>
                            <td className="px-1 py-1.5 text-right text-muted-text">
                              {item.quantity}
                            </td>
                            <td className="px-1 py-1.5 text-right text-muted-text">
                              {formatCurrency(item.costPrice)}
                            </td>
                            <td className="px-1 py-1.5 text-right font-medium text-dark-text">
                              {formatCurrency(item.value)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <div className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-navy text-xs uppercase tracking-wide text-white">
            <tr>
              <th className="px-4 py-3">Product</th>
              <th className="px-4 py-3">SKU</th>
              <th className="px-4 py-3">On hand</th>
              {canAdjust && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={canAdjust ? 4 : 3} className="px-4 py-8">
                  <Spinner label="Loading inventory..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && !branchId && (
              <tr>
                <td colSpan={canAdjust ? 4 : 3} className="px-4 py-8 text-center text-muted-text">
                  No branches set up yet.
                </td>
              </tr>
            )}
            {!isLoading && !error && branchId && rows.length === 0 && (
              <tr>
                <td colSpan={canAdjust ? 4 : 3} className="px-4 py-8 text-center text-muted-text">
                  {search
                    ? `No products match "${search}" at this branch.`
                    : "No stock recorded at this branch yet."}
                </td>
              </tr>
            )}
            {!isLoading &&
              rows.map((row, i) => (
                <tr
                  key={row.id}
                  className={`border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-dark-text">{row.product.name}</td>
                  <td className="px-4 py-3 text-muted-text">{row.product.sku || "—"}</td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        row.quantity <= 0
                          ? "badge-error"
                          : row.quantity <= LOW_STOCK_THRESHOLD
                            ? "badge-warning"
                            : "badge-success"
                      }
                    >
                      {row.quantity}
                    </span>
                  </td>
                  {canAdjust && (
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => setAdjustRow(row)} className="btn-secondary">
                        <SlidersHorizontal className="h-4 w-4" />
                        Adjust
                      </button>
                    </td>
                  )}
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {!isLoading && total > 0 && (
        <div className="flex items-center justify-between text-sm text-muted-text">
          <span>
            Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}{" "}
            products
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setIsLoading(true);
                setPage((p) => Math.max(1, p - 1));
              }}
              disabled={page <= 1}
              className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </button>
            <span>
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => {
                setIsLoading(true);
                setPage((p) => Math.min(totalPages, p + 1));
              }}
              disabled={page >= totalPages}
              className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {adjustRow && (
        <AdjustStockModal
          row={adjustRow}
          branchId={branchId}
          onClose={() => setAdjustRow(null)}
          onAdjusted={(message) => {
            setAdjustRow(null);
            setNotice(message);
            setIsLoading(true);
            load(search, page, branchId);
          }}
        />
      )}
    </div>
  );
}

function AdjustStockModal({
  row,
  branchId,
  onClose,
  onAdjusted,
}: {
  row: InventoryRow;
  branchId: string;
  onClose: () => void;
  onAdjusted: (message: string) => void;
}) {
  const [movementType, setMovementType] = useState<MovementType>("ADJUSTMENT");
  const [delta, setDelta] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const parsed = Number(delta);
  const isValidNumber = delta.trim() !== "" && Number.isFinite(parsed);
  const resulting = isValidNumber ? row.quantity + parsed : row.quantity;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!isValidNumber) {
      setError("Enter how much to add or remove.");
      return;
    }
    if (parsed === 0) {
      setError("Enter a non-zero amount.");
      return;
    }
    if (resulting < 0) {
      setError(
        `That would take stock to ${resulting}. You can remove at most ${row.quantity}.`,
      );
      return;
    }

    setIsSaving(true);
    try {
      // The API takes a delta, not an absolute figure.
      await apiFetch("/inventory/adjust", {
        method: "POST",
        body: JSON.stringify({
          branchId,
          productId: row.productId,
          quantity: parsed,
          movementType,
        }),
      });
      onAdjusted(
        `${row.product.name}: ${parsed > 0 ? "+" : ""}${parsed} → ${resulting} on hand.`,
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not adjust stock.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Modal title={`Adjust stock — ${row.product.name}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex items-center justify-between rounded-md bg-light-grey px-3 py-2 text-sm">
          <span className="text-muted-text">Currently on hand</span>
          <span className="font-semibold text-navy">{row.quantity}</span>
        </div>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-dark-text">Reason</span>
          <select
            value={movementType}
            onChange={(e) => setMovementType(e.target.value as MovementType)}
            className="input"
          >
            {ADJUSTMENT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-dark-text">Add or remove</span>
          <input
            autoFocus
            type="number"
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
            className="input"
            placeholder="e.g. 12 to add, -3 to remove"
          />
          <span className="text-xs text-muted-text">
            Positive adds stock, negative removes it.
          </span>
        </label>

        {isValidNumber && parsed !== 0 && (
          <div className="flex items-center justify-between rounded-md border border-teal/30 bg-teal/5 px-3 py-2 text-sm">
            <span className="text-muted-text">New quantity</span>
            <span className={`font-semibold ${resulting < 0 ? "text-error" : "text-navy"}`}>
              {resulting}
            </span>
          </div>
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
          <button type="submit" disabled={isSaving} className="btn-primary">
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <SlidersHorizontal className="h-4 w-4" />
                Apply adjustment
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
