"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Search, PackageSearch, AlertCircle, ChevronLeft, ChevronRight, UploadCloud } from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import type { PaginatedProducts, Product } from "@/lib/types";
import { formatCurrency } from "@/lib/currency";
import Spinner from "@/components/Spinner";
import AppBrand from "@/components/AppBrand";

export default function ProductCatalogPage() {
  const session = useRequireSession();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  // Page size is never hardcoded here - it comes from the API's response so the backend
  // (DEFAULT_PAGE_SIZE / PRODUCTS_DEFAULT_PAGE_SIZE env var) stays the single source of truth.
  const [pageSize, setPageSize] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsLoading(true);
    setPage(1);
    fetchProducts(search, 1);
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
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
        <div className="flex items-center gap-2">
          {session.user.role === "ADMIN" && (
            <Link href="/products/import" className="btn-secondary">
              <UploadCloud className="h-4 w-4" />
              Import CSV
            </Link>
          )}
          <button
            onClick={() => router.push(dashboardPathForRole(session.user.role))}
            className="btn-secondary"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to dashboard
          </button>
          <AppBrand />
        </div>
      </div>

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

      <div className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-navy text-xs uppercase tracking-wide text-white">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">SKU</th>
              <th className="px-4 py-3">Barcode</th>
              <th className="px-4 py-3">Price</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={6} className="px-4 py-8">
                  <Spinner label="Loading products..." />
                </td>
              </tr>
            )}
            {!isLoading && products.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-muted-text">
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
                    {formatCurrency(product.unitPrice)}
                  </td>
                  <td className="px-4 py-3 text-muted-text">{product.category || "—"}</td>
                  <td className="px-4 py-3">
                    <span className={product.isActive ? "badge-success" : "badge-neutral"}>
                      {product.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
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
    </div>
  );
}
