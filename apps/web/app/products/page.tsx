"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Search,
  PackageSearch,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  PlusCircle,
  CheckCircle2,
  Trash2,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import type { Branch, PaginatedProducts, Product } from "@/lib/types";
import { formatCurrency } from "@/lib/currency";
import { formatMarginPct } from "@/lib/margin";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import DashboardLayout from "@/components/DashboardLayout";
import InlineEditableNumber from "@/components/InlineEditableNumber";

export default function ProductCatalogPage() {
  const session = useRequireSession();
  const [search, setSearch] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  // Page size is never hardcoded here - it comes from the API's response so the backend
  // (DEFAULT_PAGE_SIZE / PRODUCTS_DEFAULT_PAGE_SIZE env var) stays the single source of truth.
  const [pageSize, setPageSize] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Holds either a single product (row delete) or "selected" (bulk delete) while the
  // confirmation modal is open - null means the modal is closed.
  const [deleteTarget, setDeleteTarget] = useState<Product | "selected" | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Guards against out-of-order responses: if a slower, older request resolves after a
  // newer one, its result is discarded instead of overwriting the newer data. Also aborts
  // the in-flight request so a stale response never even finishes fetching.
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // No synchronous setState before the first await, so calling this from an effect
  // doesn't trip react-hooks/set-state-in-effect. The loading flag starts true and is
  // re-armed by the handlers that trigger a refetch.
  async function fetchProducts(query: string, pageToFetch: number) {
    const requestId = ++requestIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const params = new URLSearchParams();
      if (query) params.set("search", query);
      params.set("page", String(pageToFetch));
      const result = await apiFetch<PaginatedProducts>(
        `/products?${params.toString()}`,
        { signal: controller.signal },
      );
      if (requestId !== requestIdRef.current) return;
      setProducts(result.data);
      setTotal(result.total);
      setPageSize(result.pageSize);
      setSelectedIds(new Set());
      setError(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (requestId !== requestIdRef.current) return;
      setError("Could not load products.");
    } finally {
      if (requestId === requestIdRef.current) setIsLoading(false);
    }
  }

  // Initial load, and reload whenever the page changes (Prev/Next).
  useEffect(() => {
    if (!session) return;
    (async () => {
      await fetchProducts(search, page);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, page]);

  // Live/debounced search: fires ~300ms after the user stops typing. Skips its first
  // run (on mount) since the mount-load effect above already covers the initial fetch -
  // this effect only reacts to subsequent changes to `search`.
  const skipNextDebounce = useRef(true);
  useEffect(() => {
    if (!session) return;
    if (skipNextDebounce.current) {
      skipNextDebounce.current = false;
      return;
    }
    const timeoutId = setTimeout(() => {
      setIsLoading(true);
      setPage(1);
      fetchProducts(search, 1);
    }, 300);
    return () => clearTimeout(timeoutId);

  }, [search, session]);

  if (!session) return null;

  const canManage = session.user.role === "ADMIN" || session.user.role === "MANAGER";

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsLoading(true);
    setPage(1);
    fetchProducts(search, 1);
  }

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // UI-HIGH-05: updates the row in place rather than a full refetch - a
  // PATCH that only changed one field doesn't need to re-run the search.
  async function handleInlinePriceSave(productId: string, unitPrice: number) {
    const updated = await apiFetch<Product>(`/products/${productId}`, {
      method: "PATCH",
      body: JSON.stringify({ unitPrice }),
    });
    setProducts((prev) => prev.map((p) => (p.id === productId ? updated : p)));
  }

  // Every row's id is compared individually (not just a size check) so a stale
  // selection - e.g. carried over ids that no longer match what's on screen - can't
  // make this read as "all selected" when it isn't, or vice versa.
  const allVisibleSelected =
    products.length > 0 && products.every((p) => selectedIds.has(p.id));

  function toggleSelectAll() {
    setSelectedIds((prev) => {
      if (allVisibleSelected) {
        const next = new Set(prev);
        products.forEach((p) => next.delete(p.id));
        return next;
      }
      const next = new Set(prev);
      products.forEach((p) => next.add(p.id));
      return next;
    });
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    setError(null);
    try {
      if (deleteTarget === "selected") {
        const result = await apiFetch<{ deletedCount: number; deactivatedCount: number }>(
          "/products/bulk-delete",
          {
            method: "POST",
            body: JSON.stringify({ productIds: Array.from(selectedIds) }),
          },
        );
        setNotice(bulkDeleteMessage(result));
      } else {
        const result = await apiFetch<{ deleted: boolean; name: string }>(
          `/products/${deleteTarget.id}`,
          { method: "DELETE" },
        );
        setNotice(
          result.deleted
            ? `${result.name} deleted.`
            : `${result.name} has past orders on record, so it was deactivated instead of deleted - it won't show up in the catalog or POS search anymore.`,
        );
      }
      setDeleteTarget(null);
      await fetchProducts(search, page);
    } catch {
      setError(
        deleteTarget === "selected"
          ? "Could not delete the selected products."
          : `Could not delete ${deleteTarget.name}.`,
      );
    } finally {
      setIsDeleting(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <DashboardLayout session={session}>
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy">
            <PackageSearch className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Product Catalog</h1>
            <p className="text-sm text-muted-text">
              {session.user.tenantId ? "Products for your business" : ""}
            </p>
          </div>
        </div>
        {canManage && (
          <button onClick={() => setIsCreateOpen(true)} className="btn-primary">
            <PlusCircle className="h-4 w-4" />
            Add Product
          </button>
        )}
      </div>

      {notice && (
        <p className="banner-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </p>
      )}

      <form onSubmit={handleSearchSubmit} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name..."
            className="input w-full pl-9"
          />
        </div>
        <button type="submit" className="btn-primary">
          Search
        </button>
      </form>

      {error && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      {canManage && selectedIds.size > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-teal/30 bg-teal/5 px-4 py-2.5">
          <span className="text-sm font-medium text-navy">
            {selectedIds.size} product{selectedIds.size === 1 ? "" : "s"} selected
          </span>
          <button
            type="button"
            onClick={() => setDeleteTarget("selected")}
            className="btn-danger"
          >
            <Trash2 className="h-4 w-4" />
            Delete selected
          </button>
        </div>
      )}

      <div className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-navy text-xs uppercase tracking-wide text-white">
            <tr>
              {canManage && (
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    className="h-4 w-4 accent-teal"
                    aria-label="Select all products"
                  />
                </th>
              )}
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">SKU</th>
              <th className="px-4 py-3">Barcode</th>
              <th className="px-4 py-3">Price</th>
              <th className="px-4 py-3">Margin</th>
              <th className="px-4 py-3">Category</th>
              {canManage && <th className="px-4 py-3">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={canManage ? 8 : 6} className="px-4 py-8">
                  <Spinner label="Loading products..." />
                </td>
              </tr>
            )}
            {!isLoading && products.length === 0 && (
              <tr>
                <td colSpan={canManage ? 8 : 6} className="px-4 py-6 text-center text-muted-text">
                  No products found.
                </td>
              </tr>
            )}
            {!isLoading &&
              products.map((product, index) => (
                <tr
                  key={product.id}
                  className={`group border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                    index % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                  }`}
                >
                  {canManage && (
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(product.id)}
                        onChange={() => toggleSelected(product.id)}
                        className="h-4 w-4 accent-teal"
                        aria-label={`Select ${product.name}`}
                      />
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <Link
                      href={`/products/${product.id}`}
                      className="font-medium text-dark-text transition-colors duration-150 group-hover:text-teal"
                    >
                      {product.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-muted-text">{product.sku || "—"}</td>
                  <td className="px-4 py-3 text-muted-text">{product.barcode || "—"}</td>
                  <td className="px-4 py-3 text-dark-text">
                    {canManage ? (
                      <InlineEditableNumber
                        value={Number(product.unitPrice)}
                        formatDisplay={(n) => formatCurrency(n)}
                        onSave={(n) => handleInlinePriceSave(product.id, n)}
                        label={`unit price for ${product.name}`}
                      />
                    ) : (
                      formatCurrency(product.unitPrice)
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted-text">
                    {formatMarginPct(product.unitPrice, product.costPrice)}
                  </td>
                  <td className="px-4 py-3 text-muted-text">{product.category || "—"}</td>
                  {canManage && (
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(product)}
                        className="inline-flex items-center gap-1 text-sm font-medium text-error transition-colors duration-150 hover:text-error-dark"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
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
            Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of{" "}
            {total} products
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

      {isCreateOpen && (
        <CreateProductModal
          defaultBranchId={session.user.branchId ?? undefined}
          onClose={() => setIsCreateOpen(false)}
          onCreated={async (name) => {
            setIsCreateOpen(false);
            setNotice(`${name} added.`);
            setIsLoading(true);
            setPage(1);
            await fetchProducts(search, 1);
          }}
        />
      )}

      {deleteTarget && (
        <Modal title="Delete product" onClose={() => (isDeleting ? undefined : setDeleteTarget(null))}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-dark-text">
              {deleteTarget === "selected" ? (
                <>
                  Delete <span className="font-medium">{selectedIds.size}</span> selected
                  product{selectedIds.size === 1 ? "" : "s"}? This cannot be undone.
                </>
              ) : (
                <>
                  Delete <span className="font-medium">{deleteTarget.name}</span>? This
                  cannot be undone.
                </>
              )}
            </p>
            <p className="text-sm text-muted-text">
              {deleteTarget === "selected"
                ? "Any of them that show up in a past order will be deactivated instead of deleted"
                : "If it shows up in a past order, it will be deactivated instead of deleted"}
              , so old sales still show correctly.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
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
    </DashboardLayout>
  );
}

function bulkDeleteMessage(result: { deletedCount: number; deactivatedCount: number }) {
  const parts: string[] = [];
  if (result.deletedCount > 0) {
    parts.push(`${result.deletedCount} deleted`);
  }
  if (result.deactivatedCount > 0) {
    parts.push(`${result.deactivatedCount} deactivated (had past orders on record)`);
  }
  return parts.length > 0 ? `${parts.join(", ")}.` : "Nothing was deleted.";
}

function CreateProductModal({
  defaultBranchId,
  onClose,
  onCreated,
}: {
  defaultBranchId?: string;
  onClose: () => void;
  onCreated: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [unitPrice, setUnitPrice] = useState("0");
  const [costPrice, setCostPrice] = useState("0");
  const [category, setCategory] = useState("");
  const [branches, setBranches] = useState<Branch[]>([]);
  // Defaults to the creating user's own assigned branch (managers/cashiers) - ADMIN has
  // no assigned branch so this starts empty for them, same as everywhere else that
  // primes a branch selector this way (e.g. Stock Transfers' "from branch").
  const [branchId, setBranchId] = useState(defaultBranchId ?? "");
  const [quantity, setQuantity] = useState("0");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        setBranches(await apiFetch<Branch[]>("/branches"));
      } catch {
        // Non-fatal - the branch/quantity fields just won't be usable, name/sku/etc.
        // still work and the product can be stocked later from Inventory by Branch.
      }
    })();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    const quantityValue = Number(quantity) || 0;
    if (quantityValue > 0 && !branchId) {
      setError("Choose a branch to stock the initial quantity at.");
      return;
    }
    setIsSubmitting(true);
    try {
      await apiFetch("/products", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          ...(sku.trim() && { sku: sku.trim() }),
          ...(barcode.trim() && { barcode: barcode.trim() }),
          unitPrice: Number(unitPrice) || 0,
          costPrice: Number(costPrice) || 0,
          ...(category.trim() && { category: category.trim() }),
          ...(quantityValue > 0 && { branchId, quantity: quantityValue }),
        }),
      });
      onCreated(name.trim());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not add this product.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Add product" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Name</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input"
            placeholder="e.g. 4-inch Paint Brush"
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">SKU (optional)</span>
            <input value={sku} onChange={(e) => setSku(e.target.value)} className="input" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Barcode (optional)</span>
            <input
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              className="input"
            />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Unit price</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
              className="input"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Cost price (optional)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={costPrice}
              onChange={(e) => setCostPrice(e.target.value)}
              className="input"
            />
          </label>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Category (optional)</span>
          <input value={category} onChange={(e) => setCategory(e.target.value)} className="input" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">
              Initial quantity (optional)
            </span>
            <input
              type="number"
              min={0}
              step="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="input"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">
              Branch to stock it at{Number(quantity) > 0 ? "" : " (optional)"}
            </span>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="input"
            >
              <option value="">Select branch...</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-xs text-muted-text">
          Leave quantity at 0 to add the product without stock - it can be stocked later
          from Inventory by Branch.
        </p>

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
            {isSubmitting ? "Adding..." : "Add product"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
