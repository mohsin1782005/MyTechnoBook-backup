"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Percent,
  PlusCircle,
  AlertCircle,
  Search,
  Ban,
  Pencil,
  ShieldAlert,
  ArrowLeft,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import { formatCurrency } from "@/lib/currency";
import type { PaginatedProducts, Product, Promotion, PromotionType } from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import DashboardLayout from "@/components/DashboardLayout";

const TYPE_LABELS: Record<PromotionType, string> = {
  BOGO: "Buy X Get 1 Free",
  PERCENTAGE_DISCOUNT: "Percentage Discount",
  FIXED_DISCOUNT: "Fixed Discount",
  TIERED: "Tiered Discount",
};

function describeDiscount(promo: Promotion) {
  switch (promo.type) {
    case "BOGO":
      return `Buy ${promo.minQuantity ?? 1}, get 1 free`;
    case "PERCENTAGE_DISCOUNT":
    case "TIERED":
      return `${Number(promo.discountValue)}% off`;
    case "FIXED_DISCOUNT":
      return `${formatCurrency(promo.discountValue)} off`;
  }
}

function promoLifecycleBadge(promo: Promotion) {
  if (!promo.isActive) return { label: "Inactive", cls: "badge-neutral" };
  const now = new Date();
  if (new Date(promo.endsAt) < now) return { label: "Expired", cls: "badge-error" };
  if (new Date(promo.startsAt) > now) return { label: "Upcoming", cls: "badge-warning" };
  return { label: "Active", cls: "badge-success" };
}

export default function PromotionsPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [editTarget, setEditTarget] = useState<Promotion | "new" | null>(null);

  const canManage = session?.user.role === "ADMIN" || session?.user.role === "MANAGER";

  async function load() {
    try {
      setPromotions(await apiFetch<Promotion[]>("/promotions"));
      setError(null);
    } catch {
      setError("Could not load promotions.");
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    if (!session) return;
    (async () => {
      await load();
    })();
  }, [session]);

  async function handleDeactivate(id: string) {
    setActioningId(id);
    setActionError(null);
    try {
      await apiFetch(`/promotions/${id}/deactivate`, { method: "POST" });
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "Could not deactivate this promotion.");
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
          Only an admin or branch manager can view promotions.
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
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
              <Percent className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-navy">Promotions</h1>
              <p className="text-sm text-muted-text">{promotions.length} promotions</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canManage && (
              <button onClick={() => setEditTarget("new")} className="btn-primary">
                <PlusCircle className="h-4 w-4" />
                New promotion
              </button>
            )}
          </div>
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
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Discount</th>
                <th className="px-4 py-3">Dates</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={7} className="px-4 py-8">
                    <Spinner label="Loading promotions..." />
                  </td>
                </tr>
              )}
              {!isLoading && !error && promotions.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted-text">
                    No promotions yet.
                  </td>
                </tr>
              )}
              {!isLoading &&
                promotions.map((promo, i) => {
                  const badge = promoLifecycleBadge(promo);
                  return (
                    <tr
                      key={promo.id}
                      onClick={() => canManage && setEditTarget(promo)}
                      className={`border-t border-zinc-100 transition-colors duration-150 ${
                        canManage ? "cursor-pointer hover:bg-light-grey" : ""
                      } ${i % 2 === 1 ? "bg-light-grey/60" : "bg-white"}`}
                    >
                      <td className="px-4 py-3 font-medium text-dark-text">{promo.name}</td>
                      <td className="px-4 py-3 text-muted-text">{TYPE_LABELS[promo.type]}</td>
                      <td className="px-4 py-3 text-muted-text">
                        {promo.product?.name ?? "All products"}
                      </td>
                      <td className="px-4 py-3 text-dark-text">{describeDiscount(promo)}</td>
                      <td className="px-4 py-3 text-muted-text">
                        {new Date(promo.startsAt).toLocaleDateString()} –{" "}
                        {new Date(promo.endsAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3">
                        <span className={badge.cls}>{badge.label}</span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          {canManage && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditTarget(promo);
                              }}
                              className="btn-secondary !px-2 !py-1 text-xs"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </button>
                          )}
                          {canManage && promo.isActive && (
                            <button
                              disabled={actioningId === promo.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeactivate(promo.id);
                              }}
                              className="btn-danger !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              Deactivate
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>

        {editTarget && (
          <PromotionFormModal
            existing={editTarget === "new" ? null : editTarget}
            onClose={() => setEditTarget(null)}
            onSaved={async () => {
              setEditTarget(null);
              await load();
            }}
          />
        )}
      </div>
    </DashboardLayout>
  );
}

function PromotionFormModal({
  existing,
  onClose,
  onSaved,
}: {
  existing: Promotion | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const isEdit = !!existing;

  const [name, setName] = useState(existing?.name ?? "");
  const [type, setType] = useState<PromotionType>(existing?.type ?? "PERCENTAGE_DISCOUNT");
  const [discountValue, setDiscountValue] = useState(
    existing && existing.type !== "BOGO" ? String(Number(existing.discountValue)) : "",
  );
  const [minQuantity, setMinQuantity] = useState(
    existing?.minQuantity ? String(existing.minQuantity) : "",
  );
  const [startsAt, setStartsAt] = useState(
    existing ? new Date(existing.startsAt).toISOString().slice(0, 10) : "",
  );
  const [endsAt, setEndsAt] = useState(
    existing ? new Date(existing.endsAt).toISOString().slice(0, 10) : "",
  );

  const [productSearch, setProductSearch] = useState(existing?.product?.name ?? "");
  const [productResults, setProductResults] = useState<Product[]>([]);
  const [isSearchingProducts, setIsSearchingProducts] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(existing?.product ?? null);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function fetchProductResults(query: string) {
    if (!query.trim()) {
      setProductResults([]);
      return;
    }
    const requestId = ++requestIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsSearchingProducts(true);
    try {
      const result = await apiFetch<PaginatedProducts>(
        `/products?search=${encodeURIComponent(query)}&pageSize=8`,
        { signal: controller.signal },
      );
      if (requestId !== requestIdRef.current) return;
      setProductResults(result.data);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
    } finally {
      if (requestId === requestIdRef.current) setIsSearchingProducts(false);
    }
  }

  const skipNextDebounce = useRef(true);
  useEffect(() => {
    if (skipNextDebounce.current) {
      skipNextDebounce.current = false;
      return;
    }
    const timeoutId = setTimeout(() => {
      fetchProductResults(productSearch);
    }, 300);
    return () => clearTimeout(timeoutId);
  }, [productSearch]);

  function handleSelectProduct(product: Product) {
    setSelectedProduct(product);
    setProductSearch(product.name);
    setProductResults([]);
  }

  function handleClearProduct() {
    setSelectedProduct(null);
    setProductSearch("");
    setProductResults([]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    if (!startsAt || !endsAt) {
      setError("Both a start and end date are required.");
      return;
    }
    if (type !== "BOGO" && (!discountValue || Number(discountValue) <= 0)) {
      setError("Enter a discount value greater than zero.");
      return;
    }

    setIsSubmitting(true);
    try {
      const body = {
        name: name.trim(),
        type,
        ...(type !== "BOGO" && { discountValue: Number(discountValue) }),
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        productId: selectedProduct?.id ?? null,
        ...(minQuantity && { minQuantity: Number(minQuantity) }),
      };

      if (isEdit) {
        await apiFetch(`/promotions/${existing!.id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
      } else {
        await apiFetch("/promotions", { method: "POST", body: JSON.stringify(body) });
      }
      await onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save this promotion.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title={isEdit ? "Edit promotion" : "New promotion"} onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Name</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input"
            placeholder="e.g. Summer Sale"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Type</span>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as PromotionType)}
            className="input"
          >
            {(Object.keys(TYPE_LABELS) as PromotionType[]).map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-3">
          {type !== "BOGO" && (
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-dark-text">
                {type === "FIXED_DISCOUNT" ? "Discount amount" : "Discount percentage"}
              </span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="input"
              />
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">
              {type === "BOGO" ? "Buy quantity (get 1 free)" : "Minimum quantity (optional)"}
            </span>
            <input
              type="number"
              min={1}
              value={minQuantity}
              onChange={(e) => setMinQuantity(e.target.value)}
              className="input"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Starts</span>
            <input
              type="date"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className="input"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Ends</span>
            <input
              type="date"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
              className="input"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">
            Product (leave blank to apply to all products)
          </span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
            <input
              value={productSearch}
              onChange={(e) => {
                setProductSearch(e.target.value);
                if (selectedProduct) setSelectedProduct(null);
              }}
              placeholder="Search a product, or leave blank for all"
              className="input w-full pl-9"
            />
            {selectedProduct && (
              <button
                type="button"
                onClick={handleClearProduct}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-teal hover:text-teal-dark"
              >
                Clear
              </button>
            )}
          </div>
          {(isSearchingProducts || productResults.length > 0) && !selectedProduct && (
            <div className="max-h-40 overflow-y-auto rounded-lg border border-zinc-200">
              {isSearchingProducts && (
                <div className="px-4 py-3">
                  <Spinner label="Searching..." />
                </div>
              )}
              {!isSearchingProducts &&
                productResults.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectProduct(p)}
                    className="flex w-full items-center justify-between border-t border-zinc-100 px-4 py-2 text-left text-sm transition-colors duration-150 first:border-t-0 hover:bg-light-grey"
                  >
                    <span className="text-dark-text">{p.name}</span>
                  </button>
                ))}
            </div>
          )}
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
            {isSubmitting ? "Saving..." : isEdit ? "Save changes" : "Create promotion"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
