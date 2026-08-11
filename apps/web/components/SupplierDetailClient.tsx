"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Truck, ArrowLeft, AlertCircle, Plus, Minus, ShieldAlert } from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import { formatCurrency } from "@/lib/currency";
import { recordRecentlyViewed } from "@/lib/recentlyViewed";
import type { RealPaymentMethod, SupplierDetail, SupplierLedgerEntry } from "@/lib/types";
import Spinner from "@/components/Spinner";
import DashboardLayout from "@/components/DashboardLayout";

export default function SupplierDetailClient({ supplierId }: { supplierId: string }) {
  const session = useRequireSession();
  const router = useRouter();

  const [supplier, setSupplier] = useState<SupplierDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [ledger, setLedger] = useState<SupplierLedgerEntry[]>([]);
  const [ledgerLoaded, setLedgerLoaded] = useState(false);

  async function loadSupplier() {
    try {
      const data = await apiFetch<SupplierDetail>(`/suppliers/${supplierId}`);
      setSupplier(data);
      recordRecentlyViewed({
        type: "supplier",
        id: data.id,
        label: data.name,
        href: `/suppliers/${data.id}`,
      });
      setLoadError(null);
    } catch {
      setLoadError("Could not load this supplier.");
    } finally {
      setIsLoading(false);
    }
  }

  async function loadLedger() {
    try {
      setLedger(await apiFetch<SupplierLedgerEntry[]>(`/suppliers/${supplierId}/ledger`));
    } catch {
      // Handled by the empty state - the header load error already covers hard failures.
    } finally {
      setLedgerLoaded(true);
    }
  }

  useEffect(() => {
    if (!session) return;
    (async () => {
      await Promise.all([loadSupplier(), loadLedger()]);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, supplierId]);

  if (!session) return null;

  if (session.user.role !== "ADMIN" && session.user.role !== "MANAGER") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-error-bg">
          <ShieldAlert className="h-7 w-7 text-error" />
        </div>
        <h1 className="text-xl font-semibold text-navy">Restricted area</h1>
        <p className="max-w-sm text-center text-sm text-muted-text">
          Only an admin or branch manager can view supplier details.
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

  if (isLoading) {
    return (
      <DashboardLayout session={session}>
        <div className="flex flex-1 items-center justify-center py-20">
          <Spinner label="Loading supplier..." />
        </div>
      </DashboardLayout>
    );
  }

  if (loadError || !supplier) {
    return (
      <DashboardLayout session={session}>
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-8">
          <p className="banner-error">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {loadError ?? "Supplier not found."}
          </p>
          <button onClick={() => router.push("/suppliers")} className="btn-secondary self-start">
            <ArrowLeft className="h-4 w-4" />
            Back to suppliers
          </button>
        </div>
      </DashboardLayout>
    );
  }

  const balance = Number(supplier.currentBalance);

  return (
    <DashboardLayout session={session}>
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
        <button
          onClick={() => router.push("/suppliers")}
          className="flex items-center gap-1.5 self-start text-sm text-muted-text transition-colors duration-150 hover:text-teal"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Suppliers
        </button>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
              <Truck className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-navy">{supplier.name}</h1>
              <p className="text-sm text-muted-text">
                {supplier.phone || "No phone"}
                {supplier.email && ` · ${supplier.email}`}
                {supplier.address && ` · ${supplier.address}`}
              </p>
              {(supplier.contactPerson || supplier.paymentTerms) && (
                <p className="text-sm text-muted-text">
                  {supplier.contactPerson && `Contact: ${supplier.contactPerson}`}
                  {supplier.contactPerson && supplier.paymentTerms && " · "}
                  {supplier.paymentTerms && `Terms: ${supplier.paymentTerms}`}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="card p-5">
          <p className="text-sm text-muted-text">You owe this supplier</p>
          <p className={`text-2xl font-bold ${balance > 0 ? "text-warning" : "text-success"}`}>
            {formatCurrency(Math.max(0, balance))}
          </p>
        </div>

        <LedgerSection
          supplierId={supplierId}
          entries={ledger}
          isLoaded={ledgerLoaded}
          onChanged={async () => {
            await Promise.all([loadSupplier(), loadLedger()]);
          }}
        />
      </div>
    </DashboardLayout>
  );
}

function LedgerSection({
  supplierId,
  entries,
  isLoaded,
  onChanged,
}: {
  supplierId: string;
  entries: SupplierLedgerEntry[];
  isLoaded: boolean;
  onChanged: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"none" | "purchase" | "payment">("none");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<RealPaymentMethod>("CASH");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function reset() {
    setMode("none");
    setAmount("");
    setNote("");
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const value = Number(amount);
    if (!value || value <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    setIsSubmitting(true);
    try {
      if (mode === "purchase") {
        await apiFetch(`/suppliers/${supplierId}/ledger/purchase`, {
          method: "POST",
          body: JSON.stringify({ amount: value, ...(note.trim() && { note: note.trim() }) }),
        });
      } else if (mode === "payment") {
        await apiFetch(`/suppliers/${supplierId}/ledger/payment`, {
          method: "POST",
          body: JSON.stringify({
            amount: value,
            paymentMethod,
            ...(note.trim() && { note: note.trim() }),
          }),
        });
      }
      reset();
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not record this.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setMode(mode === "purchase" ? "none" : "purchase")}
          className="btn-secondary"
        >
          <Plus className="h-4 w-4" />
          Record purchase
        </button>
        <button
          onClick={() => setMode(mode === "payment" ? "none" : "payment")}
          className="btn-secondary"
        >
          <Minus className="h-4 w-4" />
          Record payment
        </button>
      </div>

      {(mode === "purchase" || mode === "payment") && (
        <form onSubmit={handleSubmit} className="card flex flex-col gap-3 p-5">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-dark-text">Amount</span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="input"
                autoFocus
              />
            </label>
            {mode === "payment" && (
              <label className="flex flex-col gap-1">
                <span className="text-sm font-medium text-dark-text">Payment method</span>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as RealPaymentMethod)}
                  className="input"
                >
                  <option value="CASH">Cash</option>
                  <option value="BANK">Bank Account</option>
                </select>
              </label>
            )}
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Note (optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} className="input" />
          </label>

          {error && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={reset} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={isSubmitting} className="btn-primary">
              {isSubmitting
                ? "Saving..."
                : mode === "purchase"
                  ? "Record purchase"
                  : "Record payment"}
            </button>
          </div>
        </form>
      )}

      <div className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-navy text-xs uppercase tracking-wide text-white">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Note</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3 text-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            {!isLoaded && (
              <tr>
                <td colSpan={5} className="px-4 py-8">
                  <Spinner label="Loading ledger..." />
                </td>
              </tr>
            )}
            {isLoaded && entries.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-text">
                  No ledger entries yet.
                </td>
              </tr>
            )}
            {isLoaded &&
              entries.map((entry, i) => (
                <tr
                  key={entry.id}
                  className={`border-t border-zinc-100 ${i % 2 === 1 ? "bg-light-grey/60" : "bg-white"}`}
                >
                  <td className="px-4 py-3 text-muted-text">
                    {new Date(entry.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <span className={entry.direction === "DEBIT" ? "badge-warning" : "badge-success"}>
                      {entry.direction === "DEBIT" ? "Purchase" : "Payment"}
                      {entry.paymentMethod ? ` · ${entry.paymentMethod}` : ""}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-text">
                    {entry.note ||
                      (entry.purchaseOrderId
                        ? `PO #${entry.purchaseOrderId.slice(0, 8)}`
                        : "—")}
                  </td>
                  <td className="px-4 py-3 text-right text-dark-text">
                    {entry.direction === "DEBIT" ? "+" : "-"}
                    {formatCurrency(entry.amount)}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-navy">
                    {formatCurrency(entry.runningBalance)}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
