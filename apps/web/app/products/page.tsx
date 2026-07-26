"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import type { Product } from "@/lib/types";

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

  if (!session) return null;

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    fetchProducts(search);
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Product Catalog</h1>
          <p className="text-sm text-zinc-500">{session.user.tenantId ? "Products for your business" : ""}</p>
        </div>
        <button
          onClick={() => router.push(dashboardPathForRole(session.user.role))}
          className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
        >
          Back to dashboard
        </button>
      </div>

      <form onSubmit={handleSearchSubmit} className="flex gap-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by product name..."
          className="flex-1 rounded-md border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-500 focus:ring-1 focus:ring-zinc-500"
        />
        <button
          type="submit"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
        >
          Search
        </button>
      </form>

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs uppercase text-zinc-500">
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
                <td colSpan={6} className="px-4 py-6 text-center text-zinc-400">
                  Loading...
                </td>
              </tr>
            )}
            {!isLoading && products.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-zinc-400">
                  No products found.
                </td>
              </tr>
            )}
            {!isLoading &&
              products.map((product) => (
                <tr key={product.id} className="border-t border-zinc-100">
                  <td className="px-4 py-3">
                    <Link
                      href={`/products/${product.id}`}
                      className="font-medium text-zinc-900 hover:underline"
                    >
                      {product.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-zinc-600">{product.sku || "—"}</td>
                  <td className="px-4 py-3 text-zinc-600">{product.barcode || "—"}</td>
                  <td className="px-4 py-3 text-zinc-600">
                    ${Number(product.unitPrice).toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-zinc-600">{product.category || "—"}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        product.isActive
                          ? "bg-green-100 text-green-700"
                          : "bg-zinc-100 text-zinc-500"
                      }`}
                    >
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
