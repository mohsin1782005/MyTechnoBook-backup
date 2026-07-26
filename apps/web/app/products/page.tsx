"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Search, PackageSearch, AlertCircle } from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import type { Product } from "@/lib/types";
import Spinner from "@/components/Spinner";

export default function ProductCatalogPage() {
  const session = useRequireSession();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Initial load on mount - no synchronous setState before the first await, so this
  // doesn't trip react-hooks/set-state-in-effect. Manual searches use fetchProducts
  // below instead, from the form's submit handler (not an effect).
  useEffect(() => {
    if (!session) return;
    let cancelled = false;

    (async () => {
      try {
        const data = await apiFetch<Product[]>("/products");
        if (!cancelled) setProducts(data);
      } catch {
        if (!cancelled) setError("Could not load products.");
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [session]);

  async function fetchProducts(query: string) {
    setIsLoading(true);
    setError(null);
    try {
      const qs = query ? `?search=${encodeURIComponent(query)}` : "";
      const data = await apiFetch<Product[]>(`/products${qs}`);
      setProducts(data);
    } catch {
      setError("Could not load products.");
    } finally {
      setIsLoading(false);
    }
  }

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
      fetchProducts(search);
    }, 300);
    return () => clearTimeout(timeoutId);
  }, [search, session]);

  if (!session) return null;

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    fetchProducts(search);
  }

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
        <button
          onClick={() => router.push(dashboardPathForRole(session.user.role))}
          className="btn-secondary"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to dashboard
        </button>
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
                    ${Number(product.unitPrice).toFixed(2)}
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
    </div>
  );
}
