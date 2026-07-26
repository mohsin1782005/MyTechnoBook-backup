"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import type { Product, UnitOfMeasure, ProductBatch, ProductSerial } from "@/lib/types";

export default function ProductDetailClient({ productId }: { productId: string }) {
  const session = useRequireSession();
  const router = useRouter();

  const [product, setProduct] = useState<Product | null>(null);
  const [units, setUnits] = useState<UnitOfMeasure[]>([]);
  const [batches, setBatches] = useState<ProductBatch[]>([]);
  const [serials, setSerials] = useState<ProductSerial[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: "",
    sku: "",
    barcode: "",
    unitPrice: "",
    category: "",
    isActive: true,
  });

  useEffect(() => {
    if (!session) return;

    async function load() {
      setIsLoading(true);
      setError(null);
      try {
        const [productData, unitsData, batchesData, serialsData] = await Promise.all([
          apiFetch<Product>(`/products/${productId}`),
          apiFetch<UnitOfMeasure[]>(`/units-of-measure?productId=${productId}`),
          apiFetch<ProductBatch[]>(`/product-batches?productId=${productId}`),
          apiFetch<ProductSerial[]>(`/product-serials?productId=${productId}`),
        ]);
        setProduct(productData);
        setForm({
          name: productData.name,
          sku: productData.sku ?? "",
          barcode: productData.barcode ?? "",
          unitPrice: String(productData.unitPrice),
          category: productData.category ?? "",
          isActive: productData.isActive,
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
          category: form.category || undefined,
          isActive: form.isActive,
        }),
      });
      setProduct(updated);
      setSaveMessage("Saved.");
    } catch {
      setError("Could not save changes.");
    }
  }

  if (isLoading) {
    return <div className="flex flex-1 items-center justify-center text-zinc-400">Loading...</div>;
  }

  if (error && !product) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4">
        <p className="text-sm text-red-700">{error}</p>
        <button
          onClick={() => router.push("/products")}
          className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100"
        >
          Back to catalog
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-zinc-900">{product?.name}</h1>
        <button
          onClick={() => router.push("/products")}
          className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
        >
          Back to catalog
        </button>
      </div>

      <form onSubmit={handleSave} className="flex flex-col gap-4 rounded-lg border border-zinc-200 bg-white p-6">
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
          <Field label="Active">
            <input
              type="checkbox"
              checked={form.isActive}
              disabled={!canEdit}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="mt-2 h-4 w-4"
            />
          </Field>
        </div>

        {error && product && <p className="text-sm text-red-700">{error}</p>}
        {saveMessage && <p className="text-sm text-green-700">{saveMessage}</p>}

        {canEdit && (
          <button
            type="submit"
            className="self-start rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
          >
            Save changes
          </button>
        )}
      </form>

      <InfoPanel title={`Units of Measure (${units.length})`}>
        {units.length === 0 ? (
          <EmptyRow />
        ) : (
          units.map((u) => (
            <div key={u.id} className="flex justify-between border-t border-zinc-100 px-4 py-2 text-sm">
              <span>
                {u.name} {u.isBaseUnit && <span className="text-zinc-400">(base)</span>}
              </span>
              <span className="text-zinc-500">×{Number(u.conversionToBase)}</span>
            </div>
          ))
        )}
      </InfoPanel>

      <InfoPanel title={`Batches (${batches.length})`}>
        {batches.length === 0 ? (
          <EmptyRow />
        ) : (
          batches.map((b) => (
            <div key={b.id} className="flex justify-between border-t border-zinc-100 px-4 py-2 text-sm">
              <span>{b.batchNumber}</span>
              <span className="text-zinc-500">
                qty {b.quantity}
                {b.expiryDate && ` · exp ${new Date(b.expiryDate).toLocaleDateString()}`}
              </span>
            </div>
          ))
        )}
      </InfoPanel>

      <InfoPanel title={`Serial Numbers (${serials.length})`}>
        {serials.length === 0 ? (
          <EmptyRow />
        ) : (
          serials.map((s) => (
            <div key={s.id} className="flex justify-between border-t border-zinc-100 px-4 py-2 text-sm">
              <span>{s.serialNumber}</span>
              <span className="text-zinc-500">{s.status}</span>
            </div>
          ))
        )}
      </InfoPanel>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-zinc-700">{label}</span>
      {children}
    </label>
  );
}

function InfoPanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
      <div className="bg-zinc-50 px-4 py-2 text-sm font-medium text-zinc-700">{title}</div>
      {children}
    </div>
  );
}

function EmptyRow() {
  return <div className="border-t border-zinc-100 px-4 py-3 text-sm text-zinc-400">None recorded.</div>;
}
