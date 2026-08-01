"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowLeft,
  Search,
  AlertCircle,
  ArrowRight,
  Truck,
  PackageCheck,
  XCircle,
  CheckCircle2,
  ShieldAlert,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import type {
  Branch,
  CrossBranchStock,
  PaginatedProducts,
  Product,
  StockTransfer,
} from "@/lib/types";
import Spinner from "@/components/Spinner";
import AppBrand from "@/components/AppBrand";

export default function CreateTransferPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [fromBranchId, setFromBranchId] = useState("");
  const [toBranchId, setToBranchId] = useState("");

  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [product, setProduct] = useState<Product | null>(null);
  const [stock, setStock] = useState<CrossBranchStock | null>(null);
  const [quantity, setQuantity] = useState(1);

  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [created, setCreated] = useState<StockTransfer | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isActing, setIsActing] = useState(false);

  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!session) return;
    (async () => {
      try {
        const list = await apiFetch<Branch[]>("/branches");
        setBranches(list);
        // Managers must be a party to the transfer - default the pinned side for them.
        if (session.user.branchId) {
          setFromBranchId(session.user.branchId);
        }
      } catch {
        // Non-fatal at the branches level; the form will just have no options.
      } finally {
        setBranchesLoaded(true);
      }
    })();
  }, [session]);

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

  async function handleSelectProduct(p: Product) {
    setProduct(p);
    setResults([]);
    setSearch(p.name);
    setStock(null);
    try {
      setStock(await apiFetch<CrossBranchStock>(`/inventory/product/${p.id}/branches`));
    } catch {
      // Non-fatal: the stock preview is a convenience, not a hard requirement to submit.
    }
  }

  const stockAtSource = fromBranchId
    ? stock?.branches.find((b) => b.branchId === fromBranchId)?.quantity
    : undefined;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!fromBranchId || !toBranchId) {
      setFormError("Choose both a source and destination branch.");
      return;
    }
    if (fromBranchId === toBranchId) {
      setFormError("Source and destination branch must be different.");
      return;
    }
    if (!product) {
      setFormError("Search for and select a product.");
      return;
    }
    if (quantity <= 0) {
      setFormError("Quantity must be greater than zero.");
      return;
    }

    setIsSubmitting(true);
    try {
      const transfer = await apiFetch<StockTransfer>("/stock-transfers", {
        method: "POST",
        body: JSON.stringify({ fromBranchId, toBranchId, productId: product.id, quantity }),
      });
      setCreated({
        ...transfer,
        product,
        fromBranch: branches.find((b) => b.id === fromBranchId) ?? null,
        toBranch: branches.find((b) => b.id === toBranchId) ?? null,
      });
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : "Could not create this transfer.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleAction(action: "dispatch" | "receive" | "cancel") {
    if (!created) return;
    setIsActing(true);
    setActionError(null);
    try {
      const updated = await apiFetch<StockTransfer>(`/stock-transfers/${created.id}/${action}`, {
        method: "POST",
      });
      setCreated({ ...created, status: updated.status });
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "That action could not be completed.");
    } finally {
      setIsActing(false);
    }
  }

  function handleReset() {
    setCreated(null);
    setActionError(null);
    setProduct(null);
    setSearch("");
    setStock(null);
    setQuantity(1);
    setFormError(null);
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
          Only an admin or branch manager can create stock transfers.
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
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <ArrowLeftRight className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">New Stock Transfer</h1>
            <p className="text-sm text-muted-text">Move stock from one branch to another</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => router.push("/transfers")}
            disabled={isSubmitting}
            className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Transfers
          </button>
          <AppBrand />
        </div>
      </div>

      {!created && (
        <form onSubmit={handleSubmit} className="card flex flex-col gap-5 p-6">
          {!branchesLoaded ? (
            <Spinner label="Loading branches..." />
          ) : (
            <div className="grid grid-cols-2 gap-4">
              <label className="flex flex-col gap-1">
                <span className="text-sm font-medium text-dark-text">From branch</span>
                <select
                  value={fromBranchId}
                  onChange={(e) => setFromBranchId(e.target.value)}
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
              <label className="flex flex-col gap-1">
                <span className="text-sm font-medium text-dark-text">To branch</span>
                <select
                  value={toBranchId}
                  onChange={(e) => setToBranchId(e.target.value)}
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
          )}

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Product</span>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setProduct(null);
                  setStock(null);
                }}
                placeholder="Search a product by name..."
                className="input w-full pl-9"
              />
            </div>
            {!product && search.trim() && (
              <div className="card mt-1 overflow-hidden">
                {isSearching && (
                  <div className="px-4 py-4">
                    <Spinner label="Searching..." />
                  </div>
                )}
                {!isSearching && results.length === 0 && (
                  <div className="px-4 py-4 text-center text-sm text-muted-text">
                    No products found for &ldquo;{search}&rdquo;.
                  </div>
                )}
                {!isSearching &&
                  results.map((p, i) => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => handleSelectProduct(p)}
                      className={`flex w-full items-center justify-between border-t border-zinc-100 px-4 py-2 text-left transition-colors duration-150 first:border-t-0 hover:bg-light-grey ${
                        i % 2 === 1 ? "bg-light-grey/40" : "bg-white"
                      }`}
                    >
                      <span className="font-medium text-dark-text">{p.name}</span>
                      <span className="text-sm text-muted-text">{p.sku || "No SKU"}</span>
                    </button>
                  ))}
              </div>
            )}
          </label>

          {product && stockAtSource !== undefined && (
            <p
              className={
                stockAtSource < quantity ? "banner-warning" : "banner-success"
              }
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              {stockAtSource} unit{stockAtSource === 1 ? "" : "s"} currently in stock at the
              source branch.
            </p>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Quantity</span>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(parseInt(e.target.value, 10) || 0)}
              className="input w-32"
            />
          </label>

          {formError && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-primary self-start disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowRight className="h-4 w-4" />
            {isSubmitting ? "Creating..." : "Create transfer"}
          </button>
        </form>
      )}

      {created && (
        <div className="card flex flex-col gap-4 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success-bg">
              <CheckCircle2 className="h-6 w-6 text-success" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-navy">Transfer created</h2>
              <p className="text-sm text-muted-text">
                {created.product?.name} · {created.quantity} unit
                {created.quantity === 1 ? "" : "s"}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg bg-light-grey px-4 py-3 text-sm">
            <span className="text-dark-text">
              {created.fromBranch?.name} <ArrowRight className="inline h-3.5 w-3.5" />{" "}
              {created.toBranch?.name}
            </span>
            <span
              className={
                created.status === "PENDING"
                  ? "badge-warning"
                  : created.status === "IN_TRANSIT"
                    ? "badge-neutral"
                    : created.status === "COMPLETED"
                      ? "badge-success"
                      : "badge-error"
              }
            >
              {created.status.replace("_", " ")}
            </span>
          </div>

          {actionError && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {actionError}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {created.status === "PENDING" && (
              <>
                <button
                  disabled={isActing}
                  onClick={() => handleAction("dispatch")}
                  className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Truck className="h-4 w-4" />
                  Dispatch
                </button>
                <button
                  disabled={isActing}
                  onClick={() => handleAction("cancel")}
                  className="btn-danger disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" />
                  Cancel
                </button>
              </>
            )}
            {created.status === "IN_TRANSIT" && (
              <>
                <button
                  disabled={isActing}
                  onClick={() => handleAction("receive")}
                  className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <PackageCheck className="h-4 w-4" />
                  Receive
                </button>
                <button
                  disabled={isActing}
                  onClick={() => handleAction("cancel")}
                  className="btn-danger disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" />
                  Cancel
                </button>
              </>
            )}
            {(created.status === "COMPLETED" || created.status === "CANCELLED") && (
              <p className="text-sm text-muted-text">
                This transfer is {created.status.toLowerCase()} and needs no further action.
              </p>
            )}
          </div>

          <div className="flex gap-2 border-t border-zinc-100 pt-4">
            <button onClick={handleReset} className="btn-secondary">
              Create another
            </button>
            <button onClick={() => router.push("/transfers")} className="btn-primary">
              View all transfers
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
