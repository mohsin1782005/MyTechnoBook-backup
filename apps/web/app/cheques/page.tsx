"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Banknote,
  PlusCircle,
  AlertCircle,
  CheckCircle2,
  XCircle,
  ShieldAlert,
  ArrowLeft,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import { formatCurrency } from "@/lib/currency";
import type {
  Cheque,
  ChequeRelatedType,
  ChequeStatus,
  Customer,
  PaginatedCustomers,
  Supplier,
} from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import DashboardLayout from "@/components/DashboardLayout";

const STATUS_LABELS: Record<"" | ChequeStatus, string> = {
  "": "All statuses",
  PENDING: "Pending",
  CLEARED: "Cleared",
  BOUNCED: "Bounced",
};

const RELATED_TYPE_LABELS: Record<"" | ChequeRelatedType, string> = {
  "": "All types",
  CUSTOMER_PAYMENT: "From customer",
  SUPPLIER_PAYMENT: "To supplier",
};

function statusBadgeClass(status: ChequeStatus) {
  switch (status) {
    case "PENDING":
      return "badge-warning";
    case "CLEARED":
      return "badge-success";
    case "BOUNCED":
      return "badge-error";
  }
}

export default function ChequesPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [cheques, setCheques] = useState<Cheque[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<"" | ChequeStatus>("");
  const [relatedType, setRelatedType] = useState<"" | ChequeRelatedType>("");
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (relatedType) params.set("relatedType", relatedType);
      const qs = params.toString();
      setCheques(await apiFetch<Cheque[]>(`/cheques${qs ? `?${qs}` : ""}`));
      setError(null);
    } catch {
      setError("Could not load cheques.");
    } finally {
      setIsLoading(false);
    }
  }, [status, relatedType]);

  useEffect(() => {
    if (!session) return;
    (async () => {
      await load();
    })();
  }, [session, load]);

  useEffect(() => {
    if (!session) return;
    (async () => {
      try {
        const [customerData, supplierData] = await Promise.all([
          // GET /customers now returns a {data,total,page,pageSize} envelope
          // (UI-HIGH-02); pageSize=100 (the max) for this name-resolution lookup.
          apiFetch<PaginatedCustomers>("/customers?pageSize=100"),
          apiFetch<Supplier[]>("/suppliers"),
        ]);
        setCustomers(customerData.data);
        setSuppliers(supplierData);
      } catch {
        // Non-fatal: names just won't resolve, cheque numbers/amounts still show.
      }
    })();
  }, [session]);

  async function handleAction(id: string, action: "clear" | "bounce") {
    setActioningId(id);
    setActionError(null);
    try {
      await apiFetch(`/cheques/${id}/${action}`, { method: "POST" });
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "That action could not be completed.");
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
          Only an admin or branch manager can view cheques.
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

  const relatedName = (cheque: Cheque) => {
    if (cheque.relatedType === "CUSTOMER_PAYMENT") {
      return customers.find((c) => c.id === cheque.customerId)?.name ?? "Unknown customer";
    }
    return suppliers.find((s) => s.id === cheque.supplierId)?.name ?? "Unknown supplier";
  };

  return (
    <DashboardLayout session={session}>
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
              <Banknote className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-navy">Cheques</h1>
              <p className="text-sm text-muted-text">{cheques.length} cheques</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setIsCreateOpen(true)} className="btn-primary">
              <PlusCircle className="h-4 w-4" />
              Record cheque
            </button>
          </div>
        </div>

        <div className="card flex flex-wrap items-end gap-4 p-5">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Status</span>
            <select
              value={status}
              onChange={(e) => {
                setIsLoading(true);
                setStatus(e.target.value as "" | ChequeStatus);
              }}
              className="input"
            >
              {(Object.keys(STATUS_LABELS) as ("" | ChequeStatus)[]).map((s) => (
                <option key={s || "all"} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Type</span>
            <select
              value={relatedType}
              onChange={(e) => {
                setIsLoading(true);
                setRelatedType(e.target.value as "" | ChequeRelatedType);
              }}
              className="input"
            >
              {(Object.keys(RELATED_TYPE_LABELS) as ("" | ChequeRelatedType)[]).map((t) => (
                <option key={t || "all"} value={t}>
                  {RELATED_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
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
                <th className="px-4 py-3">Cheque #</th>
                <th className="px-4 py-3">Bank</th>
                <th className="px-4 py-3">Related to</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Issued</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={7} className="px-4 py-8">
                    <Spinner label="Loading cheques..." />
                  </td>
                </tr>
              )}
              {!isLoading && !error && cheques.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted-text">
                    No cheques found.
                  </td>
                </tr>
              )}
              {!isLoading &&
                cheques.map((c, i) => (
                  <tr
                    key={c.id}
                    className={`border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                      i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                    }`}
                  >
                    <td className="px-4 py-3 font-medium text-dark-text">{c.chequeNumber}</td>
                    <td className="px-4 py-3 text-muted-text">{c.bankName}</td>
                    <td className="px-4 py-3 text-muted-text">
                      {relatedName(c)}{" "}
                      <span className="text-xs">
                        ({c.relatedType === "CUSTOMER_PAYMENT" ? "from" : "to"})
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-navy">
                      {formatCurrency(c.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <span className={statusBadgeClass(c.status)}>{c.status}</span>
                    </td>
                    <td className="px-4 py-3 text-muted-text">
                      {new Date(c.issuedDate).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        {c.status === "PENDING" ? (
                          <>
                            <button
                              disabled={actioningId === c.id}
                              onClick={() => handleAction(c.id, "clear")}
                              className="btn-secondary !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Clear
                            </button>
                            <button
                              disabled={actioningId === c.id}
                              onClick={() => handleAction(c.id, "bounce")}
                              className="btn-danger !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Bounce
                            </button>
                          </>
                        ) : (
                          <span className="text-muted-text">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {isCreateOpen && (
          <RecordChequeModal
            customers={customers}
            suppliers={suppliers}
            onClose={() => setIsCreateOpen(false)}
            onCreated={async () => {
              setIsCreateOpen(false);
              await load();
            }}
          />
        )}
      </div>
    </DashboardLayout>
  );
}

function RecordChequeModal({
  customers,
  suppliers,
  onClose,
  onCreated,
}: {
  customers: Customer[];
  suppliers: Supplier[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [chequeNumber, setChequeNumber] = useState("");
  const [bankName, setBankName] = useState("");
  const [amount, setAmount] = useState("");
  const [relatedType, setRelatedType] = useState<ChequeRelatedType>("CUSTOMER_PAYMENT");
  const [customerId, setCustomerId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [issuedDate, setIssuedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!chequeNumber.trim() || !bankName.trim()) {
      setError("Cheque number and bank name are required.");
      return;
    }
    const value = Number(amount);
    if (!value || value <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    if (relatedType === "CUSTOMER_PAYMENT" && !customerId) {
      setError("Select a customer.");
      return;
    }
    if (relatedType === "SUPPLIER_PAYMENT" && !supplierId) {
      setError("Select a supplier.");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch("/cheques", {
        method: "POST",
        body: JSON.stringify({
          chequeNumber: chequeNumber.trim(),
          bankName: bankName.trim(),
          amount: value,
          relatedType,
          issuedDate: new Date(issuedDate).toISOString(),
          ...(relatedType === "CUSTOMER_PAYMENT" ? { customerId } : { supplierId }),
        }),
      });
      await onCreated();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not record this cheque.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Record cheque" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Cheque number</span>
            <input
              autoFocus
              value={chequeNumber}
              onChange={(e) => setChequeNumber(e.target.value)}
              className="input"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Bank name</span>
            <input
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="input"
            />
          </label>
        </div>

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
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Issued date</span>
            <input
              type="date"
              value={issuedDate}
              onChange={(e) => setIssuedDate(e.target.value)}
              className="input"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">This cheque is</span>
          <select
            value={relatedType}
            onChange={(e) => {
              setRelatedType(e.target.value as ChequeRelatedType);
              setCustomerId("");
              setSupplierId("");
            }}
            className="input"
          >
            <option value="CUSTOMER_PAYMENT">A payment received from a customer</option>
            <option value="SUPPLIER_PAYMENT">A payment made to a supplier</option>
          </select>
        </label>

        {relatedType === "CUSTOMER_PAYMENT" ? (
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Customer</span>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="input"
            >
              <option value="">Select a customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Supplier</span>
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="input"
            >
              <option value="">Select a supplier...</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}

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
            {isSubmitting ? "Recording..." : "Record cheque"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
