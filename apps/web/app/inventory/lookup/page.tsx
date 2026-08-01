"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  Search,
  ArrowLeft,
  AlertCircle,
  Boxes,
  PackageSearch,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import type { CrossBranchStock, PaginatedProducts, Product } from "@/lib/types";
import Spinner from "@/components/Spinner";
import AppBrand from "@/components/AppBrand";

const LOW_STOCK_THRESHOLD = 10;

export default function CrossBranchLookupPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const [selected, setSelected] = useState<Product | null>(null);
  const [stock, setStock] = useState<CrossBranchStock | null>(null);
  const [isLoadingStock, setIsLoadingStock] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Same out-of-order guard used by the other search screens.
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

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
      if (requestId !== requestIdRef.current) return;
      setError("Could not search products.");
    } finally {
      if (requestId === requestIdRef.current) setIsSearching(false);
    }
  }

  const skipNextDebounce = useRef(true);
  useEffect(() => {
    if (!session) return;
    if (skipNextDebounce.current) {
      skipNextDebounce.current = false;
      return;
    }
    const timeoutId = setTimeout(() => {
      fetchResults(search);
    }, 300);
    return () => clearTimeout(timeoutId);
     
  }, [search, session]);

  async function handleSelect(product: Product) {
    setSelected(product);
    setResults([]);
    setSearch(product.name);
    setIsLoadingStock(true);
    setError(null);
    try {
      setStock(await apiFetch<CrossBranchStock>(`/inventory/product/${product.id}/branches`));
    } catch {
      setError("Could not load stock for this product.");
      setStock(null);
    } finally {
      setIsLoadingStock(false);
    }
  }

  if (!session) return null;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <ArrowLeftRight className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Cross-Branch Stock Lookup</h1>
            <p className="text-sm text-muted-text">
              Check whether another branch has a product in stock
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/inventory" className="btn-secondary">
            <Boxes className="h-4 w-4" />
            Inventory
          </Link>
          <button
            onClick={() => router.push(dashboardPathForRole(session.user.role))}
            className="btn-secondary"
          >
            <ArrowLeft className="h-4 w-4" />
            Dashboard
          </button>
          <AppBrand />
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
        <input
          autoFocus
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setSelected(null);
            setStock(null);
          }}
          placeholder="Search a product by name..."
          className="input w-full pl-9"
        />
      </div>

      {error && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      {/* Search results, shown until one is picked */}
      {!selected && (
        <div className="card overflow-hidden">
          {isSearching && (
            <div className="px-4 py-6">
              <Spinner label="Searching..." />
            </div>
          )}
          {!isSearching && !search.trim() && (
            <div className="px-4 py-8 text-center text-sm text-muted-text">
              Start typing to find a product.
            </div>
          )}
          {!isSearching && search.trim() && results.length === 0 && (
            <div className="px-4 py-8 text-center text-sm text-muted-text">
              No products found for &ldquo;{search}&rdquo;.
            </div>
          )}
          {!isSearching &&
            results.map((p, i) => (
              <button
                key={p.id}
                onClick={() => handleSelect(p)}
                className={`flex w-full items-center justify-between border-t border-zinc-100 px-4 py-3 text-left transition-colors duration-150 first:border-t-0 hover:bg-light-grey ${
                  i % 2 === 1 ? "bg-light-grey/40" : "bg-white"
                }`}
              >
                <div>
                  <p className="font-medium text-dark-text">{p.name}</p>
                  <p className="text-sm text-muted-text">{p.sku || "No SKU"}</p>
                </div>
                <PackageSearch className="h-4 w-4 text-muted-text" />
              </button>
            ))}
        </div>
      )}

      {isLoadingStock && (
        <div className="flex items-center justify-center py-12">
          <Spinner label="Checking every branch..." />
        </div>
      )}

      {!isLoadingStock && stock && (
        <div className="card overflow-hidden">
          <div className="border-b border-zinc-100 bg-light-grey px-5 py-3">
            <p className="font-medium text-navy">{stock.product.name}</p>
            <p className="text-sm text-muted-text">
              {stock.product.sku || "No SKU"}
              {stock.product.barcode && ` · ${stock.product.barcode}`}
            </p>
          </div>

          {stock.branches.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-muted-text">
              This business has no branches yet.
            </div>
          ) : (
            stock.branches.map((b, i) => (
              <div
                key={b.branchId}
                className={`flex items-center justify-between px-5 py-3 transition-colors duration-150 hover:bg-light-grey ${
                  i % 2 === 1 ? "bg-light-grey/40" : ""
                }`}
              >
                <span className="text-dark-text">{b.branchName}</span>
                <span
                  className={
                    b.quantity <= 0
                      ? "badge-error"
                      : b.quantity <= LOW_STOCK_THRESHOLD
                        ? "badge-warning"
                        : "badge-success"
                  }
                >
                  {b.quantity} in stock
                </span>
              </div>
            ))
          )}

          <div className="flex items-center justify-between border-t border-zinc-200 bg-light-grey px-5 py-3">
            <span className="font-medium text-dark-text">Total across all branches</span>
            <span className="text-xl font-bold text-navy">{stock.totalQuantity}</span>
          </div>
        </div>
      )}
    </div>
  );
}
