"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Ruler,
  Package,
  Hash,
  Trash2,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import type { Product, UnitOfMeasure, ProductBatch, ProductSerial, TaxRate } from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import DashboardLayout from "@/components/DashboardLayout";
import { formatMarginPct } from "@/lib/margin";
import { recordRecentlyViewed } from "@/lib/recentlyViewed";

export default function ProductDetailClient({ productId }: { productId: string }) {
  const session = useRequireSession();
  const router = useRouter();

  const [product, setProduct] = useState<Product | null>(null);
  const [units, setUnits] = useState<UnitOfMeasure[]>([]);
  const [batches, setBatches] = useState<ProductBatch[]>([]);
  const [serials, setSerials] = useState<ProductSerial[]>([]);
  // Tax build (Tier 1): every rate, not just active ones - a product
  // currently assigned a rate that's since been deactivated must still
  // show it selected, not silently fall back to blank.
  const [taxRates, setTaxRates] = useState<TaxRate[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const [form, setForm] = useState({
    name: "",
    sku: "",
    barcode: "",
    unitPrice: "",
    costPrice: "",
    category: "",
    taxRateId: "",
  });

  useEffect(() => {
    if (!session) return;

    async function load() {
      setIsLoading(true);
      setError(null);
      try {
        const [productData, unitsData, batchesData, serialsData, taxRatesData] = await Promise.all([
          apiFetch<Product>(`/products/${productId}`),
          apiFetch<UnitOfMeasure[]>(`/units-of-measure?productId=${productId}`),
          apiFetch<ProductBatch[]>(`/product-batches?productId=${productId}`),
          apiFetch<ProductSerial[]>(`/product-serials?productId=${productId}`),
          apiFetch<TaxRate[]>(`/tax-rates`),
        ]);
        setProduct(productData);
        setForm({
          name: productData.name,
          sku: productData.sku ?? "",
          barcode: productData.barcode ?? "",
          unitPrice: String(productData.unitPrice),
          costPrice: String(productData.costPrice ?? "0"),
          category: productData.category ?? "",
          taxRateId: productData.taxRateId ?? "",
        });
        setTaxRates(taxRatesData);
        recordRecentlyViewed({
          type: "product",
          id: productData.id,
          label: productData.name,
          href: `/products/${productData.id}`,
        });
        setUnits(unitsData);
        setBatches(batchesData);
        setSerials(serialsData);
      } catch (e) {
        setError(e instanceof ApiError && e.status === 404 ? "Product not found." : "Could not load product.");
      } finally {
        setIsLoading(false);
      }
    }

    load();
  }, [session, productId]);

  if (!session) return null;

  const canEdit = session.user.role === "ADMIN" || session.user.role === "MANAGER";

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaveMessage(null);
    setError(null);
    try {
      const updated = await apiFetch<Product>(`/products/${productId}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: form.name,
          sku: form.sku || undefined,
          barcode: form.barcode || undefined,
          unitPrice: Number(form.unitPrice),
          costPrice: Number(form.costPrice) || 0,
          category: form.category || undefined,
          // Tax build (Tier 1): explicit null clears the assignment - "" in
          // the <select> means "No tax" (see the Field below).
          taxRateId: form.taxRateId || null,
        }),
      });
      setProduct(updated);
      setSaveMessage("Saved.");
    } catch {
      setError("Could not save changes.");
    }
  }

  // Real delete, not a toggle - a product with no order/inventory history is removed
  // outright; one that's referenced by past orders comes back deactivated instead (the
  // API decides which, based on whether the delete hits a foreign-key constraint), and
  // it disappears from the catalog either way, so the "deactivated" case reads to the
  // user the same as if it were deleted.
  async function handleDelete() {
    if (!product) return;
    setIsDeleting(true);
    setError(null);
    try {
      await apiFetch(`/products/${productId}`, { method: "DELETE" });
      router.push("/products");
    } catch {
      setError("Could not delete this product.");
      setIsDeleting(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner label="Loading product..." />
      </div>
    );
  }

  if (error && !product) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4">
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
        <button onClick={() => router.push("/products")} className="btn-secondary">
          <ArrowLeft className="h-4 w-4" />
          Back to catalog
        </button>
      </div>
    );
  }

  return (
    <DashboardLayout session={session}>
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-8">
      <button
        onClick={() => router.push("/products")}
        className="flex items-center gap-1.5 self-start text-sm text-muted-text transition-colors duration-150 hover:text-teal"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Product Catalog
      </button>

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold text-navy">{product?.name}</h1>
          {product && (
            <span className={product.isActive ? "badge-success" : "badge-neutral"}>
              {product.isActive ? "Active" : "Inactive"}
            </span>
          )}
        </div>
        {canEdit && product && (
          <button
            type="button"
            onClick={() => setIsDeleteOpen(true)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-error transition-colors duration-150 hover:text-error-dark"
          >
            <Trash2 className="h-4 w-4" />
            Delete product
          </button>
        )}
      </div>

      <form onSubmit={handleSave} className="card flex flex-col gap-4 p-6">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Name">
            <input
              value={form.name}
              disabled={!canEdit}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="input"
            />
          </Field>
          <Field label="Category">
            <input
              value={form.category}
              disabled={!canEdit}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="input"
            />
          </Field>
          <Field label="SKU">
            <input
              value={form.sku}
              disabled={!canEdit}
              onChange={(e) => setForm({ ...form, sku: e.target.value })}
              className="input"
            />
          </Field>
          <Field label="Barcode">
            <input
              value={form.barcode}
              disabled={!canEdit}
              onChange={(e) => setForm({ ...form, barcode: e.target.value })}
              className="input"
            />
          </Field>
          <Field label="Unit Price">
            <input
              type="number"
              step="0.01"
              value={form.unitPrice}
              disabled={!canEdit}
              onChange={(e) => setForm({ ...form, unitPrice: e.target.value })}
              className="input"
            />
          </Field>
          <Field label="Cost Price">
            <input
              type="number"
              min={0}
              step="0.01"
              value={form.costPrice}
              disabled={!canEdit}
              onChange={(e) => setForm({ ...form, costPrice: e.target.value })}
              className="input"
            />
          </Field>
          <Field label="Gross Margin">
            <p className="flex h-9 items-center px-1 text-sm font-medium text-dark-text">
              {formatMarginPct(form.unitPrice, form.costPrice)}
            </p>
          </Field>
          <Field label="Tax Rate">
            <select
              value={form.taxRateId}
              disabled={!canEdit}
              onChange={(e) => setForm({ ...form, taxRateId: e.target.value })}
              className="input"
            >
              <option value="">No tax</option>
              {taxRates.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({Number(r.rate).toFixed(2)}%){!r.isActive ? " - inactive" : ""}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {error && product && (
          <p className="banner-error">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </p>
        )}
        {saveMessage && (
          <p className="banner-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {saveMessage}
          </p>
        )}

        {canEdit && (
          <button type="submit" className="btn-primary self-start">
            Save changes
          </button>
        )}
      </form>

      <InfoPanel icon={<Ruler className="h-4 w-4" />} title={`Units of Measure (${units.length})`}>
        {units.length === 0 ? (
          <EmptyRow />
        ) : (
          units.map((u, i) => (
            <div
              key={u.id}
              className={`flex justify-between px-4 py-2 text-sm ${i % 2 === 1 ? "bg-light-grey/60" : ""}`}
            >
              <span className="text-dark-text">
                {u.name} {u.isBaseUnit && <span className="text-muted-text">(base)</span>}
              </span>
              <span className="text-muted-text">×{Number(u.conversionToBase)}</span>
            </div>
          ))
        )}
      </InfoPanel>

      <InfoPanel icon={<Package className="h-4 w-4" />} title={`Batches (${batches.length})`}>
        {batches.length === 0 ? (
          <EmptyRow />
        ) : (
          batches.map((b, i) => (
            <div
              key={b.id}
              className={`flex justify-between px-4 py-2 text-sm ${i % 2 === 1 ? "bg-light-grey/60" : ""}`}
            >
              <span className="text-dark-text">{b.batchNumber}</span>
              <span className="text-muted-text">
                qty {b.quantity}
                {b.expiryDate && ` · exp ${new Date(b.expiryDate).toLocaleDateString()}`}
              </span>
            </div>
          ))
        )}
      </InfoPanel>

      <InfoPanel icon={<Hash className="h-4 w-4" />} title={`Serial Numbers (${serials.length})`}>
        {serials.length === 0 ? (
          <EmptyRow />
        ) : (
          serials.map((s, i) => (
            <div
              key={s.id}
              className={`flex items-center justify-between px-4 py-2 text-sm ${
                i % 2 === 1 ? "bg-light-grey/60" : ""
              }`}
            >
              <span className="text-dark-text">{s.serialNumber}</span>
              <span className={serialBadgeClass(s.status)}>{s.status}</span>
            </div>
          ))
        )}
      </InfoPanel>
    </div>

    {isDeleteOpen && product && (
      <Modal title="Delete product" onClose={() => (isDeleting ? undefined : setIsDeleteOpen(false))}>
        <div className="flex flex-col gap-4">
          <p className="text-sm text-dark-text">
            Delete <span className="font-medium">{product.name}</span>? This cannot be
            undone.
          </p>
          <p className="text-sm text-muted-text">
            If it&apos;s referenced by a past order it will be deactivated instead, so old
            sales still show correctly.
          </p>
          {error && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsDeleteOpen(false)}
              disabled={isDeleting}
              className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={isDeleting}
              className="btn-danger disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isDeleting ? "Deleting..." : "Delete"}
            </button>
          </div>
        </div>
      </Modal>
    )}
    </DashboardLayout>
  );
}

function serialBadgeClass(status: ProductSerial["status"]) {
  switch (status) {
    case "IN_STOCK":
      return "badge-success";
    case "RETURNED":
      return "badge-warning";
    case "SOLD":
    case "TRANSFERRED":
    default:
      return "badge-neutral";
  }
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-dark-text">{label}</span>
      {children}
    </label>
  );
}

function InfoPanel({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-2 border-b border-zinc-100 bg-light-grey px-4 py-2 text-sm font-medium text-navy">
        {icon}
        {title}
      </div>
      {children}
    </div>
  );
}

function EmptyRow() {
  return <div className="px-4 py-3 text-sm text-muted-text">None recorded.</div>;
}
