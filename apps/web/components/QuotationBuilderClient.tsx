"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  FileText,
  Search,
  Plus,
  Minus,
  Trash2,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ShoppingCart,
  Printer,
  Store,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import type {
  Branch,
  Customer,
  PaginatedCustomers,
  PaginatedProducts,
  Product,
  QuotationWithItems,
  RealPaymentMethod,
} from "@/lib/types";
import { formatCurrency } from "@/lib/currency";
import Spinner from "@/components/Spinner";
import DashboardLayout from "@/components/DashboardLayout";

interface CartLine {
  product: Product;
  quantity: number;
  unitPrice: number;
}

const STATUS_BADGE: Record<QuotationWithItems["status"], string> = {
  DRAFT: "badge-neutral",
  SENT: "badge-warning",
  CONVERTED: "badge-success",
  EXPIRED: "badge-error",
};

export default function QuotationBuilderClient({ quotationId }: { quotationId?: string }) {
  const session = useRequireSession();
  const router = useRouter();
  const isViewMode = Boolean(quotationId);
  // Section 1.2: a Cashier or Manager builds quotations for their own branch
  // only - the create form pre-fills it already (see the setup effect
  // below), this locks it to a static label instead of an editable dropdown,
  // same pattern as POS/Inventory by Branch. Admin (no assigned branch,
  // normally) still gets the picker.
  const isPinned = Boolean(session?.user.branchId);

  const [branches, setBranches] = useState<Branch[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [setupLoaded, setSetupLoaded] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  const [branchId, setBranchId] = useState("");
  const [customerId, setCustomerId] = useState("");

  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [quotation, setQuotation] = useState<QuotationWithItems | null>(null);
  const [isLoadingQuotation, setIsLoadingQuotation] = useState(isViewMode);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [tillId, setTillId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<RealPaymentMethod>("CASH");
  const [convertError, setConvertError] = useState<string | null>(null);
  const [isConverting, setIsConverting] = useState(false);
  const [convertedOrderId, setConvertedOrderId] = useState<string | null>(null);

  // Section 1.2 perf fix: this used to Promise.all branches + up to 100
  // customers and gate the entire form behind both resolving, with no
  // loading indicator at all in between - a blank screen for however long
  // the slower of the two took. Only the branch is actually required to
  // start building a quotation (customer is optional / defaults to
  // walk-in), so branches now loads on its own and unblocks the form the
  // moment it resolves; customers loads independently right after and only
  // disables its own dropdown while in flight, matching the searchable-
  // customer-picker precedent already on POS (see lib/api.ts callers).
  useEffect(() => {
    if (!session) return;
    (async () => {
      try {
        const branchData = await apiFetch<Branch[]>("/branches");
        setBranches(branchData);
        if (!isViewMode && session.user.branchId) {
          setBranchId(session.user.branchId);
        } else if (!isViewMode && branchData[0]) {
          setBranchId(branchData[0].id);
        }
      } catch {
        setSetupError("Could not load branches.");
      } finally {
        setSetupLoaded(true);
      }
    })();
  }, [session, isViewMode]);

  const [customersLoading, setCustomersLoading] = useState(true);
  useEffect(() => {
    if (!session) return;
    (async () => {
      setCustomersLoading(true);
      try {
        // GET /customers now returns a {data,total,page,pageSize} envelope
        // (UI-HIGH-02) - pageSize=100 (the max) keeps this dropdown's prior
        // near-complete coverage rather than the new 50-row default.
        const customerData = await apiFetch<PaginatedCustomers>("/customers?pageSize=100");
        setCustomers(customerData.data);
      } catch {
        // Non-fatal, unlike a failed branch load - the customer field just
        // stays on "Walk-in / no customer" instead of blocking the form.
      } finally {
        setCustomersLoading(false);
      }
    })();
  }, [session]);

  useEffect(() => {
    if (!session || !isViewMode || !quotationId) return;
    (async () => {
      try {
        setQuotation(await apiFetch<QuotationWithItems>(`/quotations/${quotationId}`));
        setLoadError(null);
      } catch {
        setLoadError("Could not load this quotation.");
      } finally {
        setIsLoadingQuotation(false);
      }
    })();
  }, [session, isViewMode, quotationId]);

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

  function addToCart(product: Product) {
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        return prev.map((l) =>
          l.product.id === product.id ? { ...l, quantity: l.quantity + 1 } : l,
        );
      }
      return [...prev, { product, quantity: 1, unitPrice: Number(product.unitPrice) }];
    });
    setSearch("");
    setResults([]);
  }

  function updateQuantity(productId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((l) => (l.product.id === productId ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
  }

  function updatePrice(productId: string, price: number) {
    setCart((prev) =>
      prev.map((l) => (l.product.id === productId ? { ...l, unitPrice: price } : l)),
    );
  }

  function removeLine(productId: string) {
    setCart((prev) => prev.filter((l) => l.product.id !== productId));
  }

  const cartTotal = cart.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!branchId) {
      setFormError("Select a branch.");
      return;
    }
    if (cart.length === 0) {
      setFormError("Add at least one product.");
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await apiFetch<QuotationWithItems>("/quotations", {
        method: "POST",
        body: JSON.stringify({
          branchId,
          ...(customerId && { customerId }),
          items: cart.map((l) => ({
            productId: l.product.id,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
          })),
        }),
      });
      setQuotation({
        ...created,
        customer: customers.find((c) => c.id === customerId) ?? null,
        items: created.items.map((it) => ({
          ...it,
          product: cart.find((l) => l.product.id === it.productId)?.product ?? null,
        })),
      });
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : "Could not create this quotation.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const selectedBranch = branches.find((b) => b.id === quotation?.branchId);

  async function handleConvert() {
    if (!quotation) return;
    setConvertError(null);
    if (!tillId) {
      setConvertError("Select a till.");
      return;
    }
    if (paymentMethod === "CREDIT" && !quotation.customerId) {
      setConvertError("This quotation has no customer, so it can't be sold on credit.");
      return;
    }

    setIsConverting(true);
    try {
      const order = await apiFetch<{ id: string }>(`/quotations/${quotation.id}/convert`, {
        method: "POST",
        body: JSON.stringify({ tillId, paymentMethod }),
      });
      setQuotation({ ...quotation, status: "CONVERTED" });
      setConvertedOrderId(order.id);
    } catch (e) {
      setConvertError(e instanceof ApiError ? e.message : "Could not convert this quotation.");
    } finally {
      setIsConverting(false);
    }
  }

  if (!session) return null;

  const canConvert = quotation && (quotation.status === "DRAFT" || quotation.status === "SENT");

  // Quotations List is ADMIN/MANAGER-only (a cashier reaches this screen via POS's
  // "New quotation" link, not the list) - sending a cashier "back" there would just dead-end
  // on the restricted-area screen, so their back link goes to POS instead.
  const backHref = session.user.role === "CASHIER" ? "/pos" : "/quotations";
  const backLabel = session.user.role === "CASHIER" ? "Back to POS" : "Back to Quotations";

  return (
    <DashboardLayout session={session}>
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
      <button
        onClick={() => router.push(backHref)}
        className="flex items-center gap-1.5 self-start text-sm text-muted-text transition-colors duration-150 hover:text-teal"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {backLabel}
      </button>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <FileText className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">
              {isViewMode ? "Quotation" : "New Quotation"}
            </h1>
            <p className="text-sm text-muted-text">
              {isViewMode ? "Review or convert this quotation to a sale" : "Build a quote for a customer"}
            </p>
          </div>
        </div>
      </div>

      {setupError && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {setupError}
        </p>
      )}

      {isViewMode && isLoadingQuotation && (
        <div className="flex items-center justify-center py-16">
          <Spinner label="Loading quotation..." />
        </div>
      )}

      {/* Section 1.2 perf fix: this state previously had no loading
          indicator at all - the header would render, then the whole body
          stayed blank until branches finished loading, which read as the
          screen being frozen/slow even when the fetch itself was quick. */}
      {!isViewMode && !quotation && !setupLoaded && (
        <div className="flex items-center justify-center py-16">
          <Spinner label="Loading..." />
        </div>
      )}

      {isViewMode && loadError && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {loadError}
        </p>
      )}

      {!isViewMode && !quotation && setupLoaded && (
        <form onSubmit={handleSubmit} className="card flex flex-col gap-5 p-6">
          <div className="grid grid-cols-2 gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-dark-text">Branch</span>
              {isPinned ? (
                <span className="inline-flex items-center gap-2 rounded-md bg-light-grey px-3 py-2 text-sm font-medium text-navy">
                  <Store className="h-4 w-4 text-teal" />
                  {branches.find((b) => b.id === branchId)?.name ?? "Your branch"}
                </span>
              ) : (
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
              )}
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-dark-text">Customer (optional)</span>
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                disabled={customersLoading}
                className="input disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="">
                  {customersLoading ? "Loading customers..." : "Walk-in / no customer"}
                </option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Add products</span>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search a product by name..."
                className="input w-full pl-9"
              />
            </div>
            {search.trim() && (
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
                      onClick={() => addToCart(p)}
                      className={`flex w-full items-center justify-between border-t border-zinc-100 px-4 py-2 text-left transition-colors duration-150 first:border-t-0 hover:bg-light-grey ${
                        i % 2 === 1 ? "bg-light-grey/40" : "bg-white"
                      }`}
                    >
                      <span className="font-medium text-dark-text">{p.name}</span>
                      <span className="text-sm text-muted-text">
                        {formatCurrency(p.unitPrice)}
                      </span>
                    </button>
                  ))}
              </div>
            )}
          </label>

          <div className="card overflow-hidden">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-5 py-8 text-center text-sm text-muted-text">
                <ShoppingCart className="h-6 w-6" />
                No products added yet.
              </div>
            ) : (
              cart.map((line, i) => (
                <div
                  key={line.product.id}
                  className={`flex items-center justify-between gap-3 border-t border-zinc-100 px-4 py-3 first:border-t-0 ${
                    i % 2 === 1 ? "bg-light-grey/40" : "bg-white"
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate font-medium text-dark-text">
                    {line.product.name}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateQuantity(line.product.id, -1)}
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-300 text-dark-text transition-colors duration-150 hover:border-teal hover:text-teal"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-6 text-center text-sm font-semibold text-navy">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateQuantity(line.product.id, 1)}
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-300 text-dark-text transition-colors duration-150 hover:border-teal hover:text-teal"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={line.unitPrice}
                    onChange={(e) => updatePrice(line.product.id, Number(e.target.value) || 0)}
                    className="input w-24 text-right"
                  />
                  <span className="w-20 text-right font-medium text-navy">
                    {formatCurrency(line.quantity * line.unitPrice)}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeLine(line.product.id)}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-error transition-colors duration-150 hover:bg-error-bg"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
            {cart.length > 0 && (
              <div className="flex items-center justify-between border-t border-zinc-200 bg-light-grey px-4 py-3">
                <span className="font-medium text-dark-text">Total</span>
                <span className="text-lg font-bold text-navy">{formatCurrency(cartTotal)}</span>
              </div>
            )}
          </div>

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
            {isSubmitting ? "Creating..." : "Create quotation"}
          </button>
        </form>
      )}

      {quotation && (
        <div className="card flex flex-col gap-4 p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-medium text-navy">
                {quotation.customer?.name ?? "Walk-in / no customer"}
              </p>
              <p className="text-sm text-muted-text">
                {selectedBranch?.name ?? "—"} ·{" "}
                {new Date(quotation.createdAt).toLocaleString()}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => window.print()} className="btn-secondary py-1.5 text-sm">
                <Printer className="h-4 w-4" />
                Print
              </button>
              <span className={STATUS_BADGE[quotation.status]}>{quotation.status}</span>
            </div>
          </div>

          {/* UI-CRIT-04: print-only, see globals.css's .printable-doc rule. */}
          <div className="printable-doc" style={{ display: "none" }}>
            <p className="doc-title">Quotation</p>
            <p className="doc-subtitle">
              {new Date(quotation.createdAt).toLocaleDateString()} · {quotation.status}
            </p>
            <div className="doc-meta">
              <span>Customer: {quotation.customer?.name ?? "Walk-in"}</span>
              <span>Branch: {selectedBranch?.name ?? "—"}</span>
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
                {quotation.items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.product?.name ?? "Unknown product"}</td>
                    <td>{it.quantity}</td>
                    <td>{formatCurrency(it.unitPrice)}</td>
                    <td>{formatCurrency(it.subtotal)}</td>
                  </tr>
                ))}
                <tr className="doc-total-row">
                  <td colSpan={3}>Total</td>
                  <td>{formatCurrency(quotation.totalAmount)}</td>
                </tr>
              </tbody>
            </table>
            <p className="doc-footer">This is a quotation, not an invoice - prices are not guaranteed until converted to a sale.</p>
          </div>

          <div className="rounded-lg border border-zinc-100">
            {quotation.items.map((it, i) => (
              <div
                key={it.id}
                className={`flex items-center justify-between px-4 py-2 text-sm ${
                  i % 2 === 1 ? "bg-light-grey/40" : "bg-white"
                }`}
              >
                <span className="text-dark-text">
                  {it.product?.name ?? "Unknown product"}{" "}
                  <span className="text-muted-text">×{it.quantity}</span>
                </span>
                <span className="font-medium text-dark-text">
                  {formatCurrency(it.subtotal)}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between border-t border-zinc-200 bg-light-grey px-4 py-3">
              <span className="font-medium text-dark-text">Total</span>
              <span className="text-lg font-bold text-navy">
                {formatCurrency(quotation.totalAmount)}
              </span>
            </div>
          </div>

          {convertedOrderId && (
            <p className="banner-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Converted to order #{convertedOrderId.slice(0, 8)}.
            </p>
          )}

          {canConvert && !convertedOrderId && (
            <div className="flex flex-col gap-3 rounded-lg border border-teal/30 bg-teal/5 p-4">
              <p className="text-sm font-medium text-navy">Convert to sale</p>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-sm text-muted-text">Till</span>
                  <select
                    value={tillId}
                    onChange={(e) => setTillId(e.target.value)}
                    className="input"
                  >
                    <option value="">Select till...</option>
                    {selectedBranch?.tills.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm text-muted-text">Payment method</span>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as RealPaymentMethod)}
                    className="input"
                  >
                    <option value="CASH">Cash</option>
                    <option value="CARD">Card</option>
                    <option value="BANK">Bank Account</option>
                    <option value="CREDIT">Credit</option>
                  </select>
                </label>
              </div>

              {convertError && (
                <p className="banner-error">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {convertError}
                </p>
              )}

              <button
                onClick={handleConvert}
                disabled={isConverting}
                className="btn-primary self-start disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {isConverting ? "Converting..." : "Convert to sale"}
              </button>
            </div>
          )}

          {quotation.status === "CONVERTED" && !convertedOrderId && (
            <p className="text-sm text-muted-text">
              This quotation has already been converted to a sale.
            </p>
          )}
          {quotation.status === "EXPIRED" && (
            <p className="text-sm text-muted-text">This quotation has expired.</p>
          )}

          <div className="flex gap-2 border-t border-zinc-100 pt-4">
            {!isViewMode && (
              <button
                onClick={() => {
                  setQuotation(null);
                  setCart([]);
                  setCustomerId("");
                  setConvertedOrderId(null);
                }}
                className="btn-secondary"
              >
                Create another
              </button>
            )}
            {(session.user.role === "ADMIN" || session.user.role === "MANAGER") && (
              <button onClick={() => router.push("/quotations")} className="btn-primary">
                View all quotations
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
    </DashboardLayout>
  );
}
