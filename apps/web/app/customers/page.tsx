"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Users, ArrowLeft, PlusCircle, AlertCircle, Search, CheckCircle2 } from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import { formatCurrency } from "@/lib/currency";
import type { Customer } from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import AppBrand from "@/components/AppBrand";

export default function CustomersListPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const canCreate = session?.user.role === "ADMIN" || session?.user.role === "MANAGER";

  async function load() {
    try {
      setCustomers(await apiFetch<Customer[]>("/customers"));
      setError(null);
    } catch {
      setError("Could not load customers.");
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

  if (!session) return null;

  const query = search.trim().toLowerCase();
  const visible = query
    ? customers.filter(
        (c) =>
          c.name.toLowerCase().includes(query) ||
          (c.phone && c.phone.toLowerCase().includes(query)),
      )
    : customers;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <Users className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Customers</h1>
            <p className="text-sm text-muted-text">{customers.length} customers</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canCreate && (
            <button onClick={() => setIsCreateOpen(true)} className="btn-primary">
              <PlusCircle className="h-4 w-4" />
              Add customer
            </button>
          )}
          <button
            onClick={() => router.push(dashboardPathForRole(session.user.role))}
            className="btn-secondary"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to dashboard
          </button>
          <AppBrand />
        </div>
      </div>

      {notice && (
        <p className="banner-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </p>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name or phone..."
          className="input w-full pl-9"
        />
      </div>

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
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">ID number</th>
              <th className="px-4 py-3 text-right">Credit limit</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={4} className="px-4 py-8">
                  <Spinner label="Loading customers..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && visible.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-text">
                  {customers.length === 0
                    ? "No customers yet."
                    : `No customers match "${search}".`}
                </td>
              </tr>
            )}
            {!isLoading &&
              visible.map((c, i) => (
                <tr
                  key={c.id}
                  onClick={() => router.push(`/customers/${c.id}`)}
                  className={`cursor-pointer border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-dark-text">{c.name}</td>
                  <td className="px-4 py-3 text-muted-text">{c.phone || "—"}</td>
                  <td className="px-4 py-3 text-muted-text">{c.idNumber || "—"}</td>
                  <td className="px-4 py-3 text-right text-dark-text">
                    {formatCurrency(c.creditLimit)}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {isCreateOpen && (
        <CreateCustomerModal
          onClose={() => setIsCreateOpen(false)}
          onCreated={async (name) => {
            setIsCreateOpen(false);
            setNotice(`${name} added.`);
            await load();
          }}
        />
      )}
    </div>
  );
}

function CreateCustomerModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [idNumber, setIdNumber] = useState("");
  const [creditLimit, setCreditLimit] = useState("0");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    setIsSubmitting(true);
    try {
      await apiFetch("/customers", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          ...(phone.trim() && { phone: phone.trim() }),
          ...(idNumber.trim() && { idNumber: idNumber.trim() }),
          creditLimit: Number(creditLimit) || 0,
        }),
      });
      onCreated(name.trim());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not add this customer.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Add customer" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Name</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input"
            placeholder="Jane Doe"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Phone (optional)</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">ID number (optional)</span>
          <input
            value={idNumber}
            onChange={(e) => setIdNumber(e.target.value)}
            className="input"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Credit limit</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={creditLimit}
            onChange={(e) => setCreditLimit(e.target.value)}
            className="input"
          />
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
            {isSubmitting ? "Adding..." : "Add customer"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
