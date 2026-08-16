"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Truck,
  PlusCircle,
  AlertCircle,
  Search,
  CheckCircle2,
  ShieldAlert,
  ArrowLeft,
  UploadCloud,
  Sparkles,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import { isInTrial } from "@/lib/trial";
import type { Supplier } from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import DashboardLayout from "@/components/DashboardLayout";
import CsvImportModal from "@/components/CsvImportModal";
import UpgradeRequestModal from "@/components/UpgradeRequestModal";

export default function SuppliersListPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isUpgradeOpen, setIsUpgradeOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Tier 4 #3: mirrors the backend's @BlockedDuringTrial('Supplier Import') -
  // same soft-upsell-only-on-the-import-action stance as Customers' list page.
  const trialBlocksImport = isInTrial();

  async function load() {
    try {
      setSuppliers(await apiFetch<Supplier[]>("/suppliers"));
      setError(null);
    } catch {
      setError("Could not load suppliers.");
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

  if (session.user.role !== "ADMIN" && session.user.role !== "MANAGER") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-error-bg">
          <ShieldAlert className="h-7 w-7 text-error" />
        </div>
        <h1 className="text-xl font-semibold text-navy">Restricted area</h1>
        <p className="max-w-sm text-center text-sm text-muted-text">
          Only an admin or branch manager can view suppliers.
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

  const query = search.trim().toLowerCase();
  const visible = query
    ? suppliers.filter(
        (s) =>
          s.name.toLowerCase().includes(query) ||
          (s.phone && s.phone.toLowerCase().includes(query)) ||
          (s.email && s.email.toLowerCase().includes(query)),
      )
    : suppliers;

  return (
    <DashboardLayout session={session}>
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
              <Truck className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-navy">Suppliers</h1>
              <p className="text-sm text-muted-text">{suppliers.length} suppliers</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => (trialBlocksImport ? setIsUpgradeOpen(true) : setIsImportOpen(true))}
              className="btn-secondary"
            >
              {trialBlocksImport ? (
                <Sparkles className="h-4 w-4" />
              ) : (
                <UploadCloud className="h-4 w-4" />
              )}
              Import CSV
            </button>
            <button onClick={() => setIsCreateOpen(true)} className="btn-primary">
              <PlusCircle className="h-4 w-4" />
              Add supplier
            </button>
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
            placeholder="Search by name, phone, or email..."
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
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Address</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={4} className="px-4 py-8">
                    <Spinner label="Loading suppliers..." />
                  </td>
                </tr>
              )}
              {!isLoading && !error && visible.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-muted-text">
                    {suppliers.length === 0
                      ? "No suppliers yet."
                      : `No suppliers match "${search}".`}
                  </td>
                </tr>
              )}
              {!isLoading &&
                visible.map((s, i) => (
                  <tr
                    key={s.id}
                    onClick={() => router.push(`/suppliers/${s.id}`)}
                    className={`cursor-pointer border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                      i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                    }`}
                  >
                    <td className="px-4 py-3 font-medium text-dark-text">{s.name}</td>
                    <td className="px-4 py-3 text-muted-text">{s.phone || "—"}</td>
                    <td className="px-4 py-3 text-muted-text">{s.email || "—"}</td>
                    <td className="px-4 py-3 text-muted-text">{s.address || "—"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {isCreateOpen && (
          <CreateSupplierModal
            onClose={() => setIsCreateOpen(false)}
            onCreated={async (name) => {
              setIsCreateOpen(false);
              setNotice(`${name} added.`);
              await load();
            }}
          />
        )}

        {isImportOpen && (
          <CsvImportModal
            title="Import suppliers"
            endpoint="/suppliers/import"
            expectedColumnsNote="Expected columns: name (required), phone, email, address, contactPerson, paymentTerms (all optional). Every valid row creates a new supplier - same as adding them one at a time, just from a file."
            onClose={() => setIsImportOpen(false)}
            onImported={async () => {
              setIsLoading(true);
              await load();
            }}
          />
        )}

        {isUpgradeOpen && (
          <UpgradeRequestModal
            tenantId={session.user.tenantId!}
            title="Unlock Supplier Import"
            pitch="Bulk-import your existing supplier list from a CSV file instead of adding them one at a time. Unlock it with Full Access."
            onClose={() => setIsUpgradeOpen(false)}
          />
        )}
      </div>
    </DashboardLayout>
  );
}

function CreateSupplierModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("");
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
      await apiFetch("/suppliers", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          ...(phone.trim() && { phone: phone.trim() }),
          ...(email.trim() && { email: email.trim() }),
          ...(address.trim() && { address: address.trim() }),
          ...(contactPerson.trim() && { contactPerson: contactPerson.trim() }),
          ...(paymentTerms.trim() && { paymentTerms: paymentTerms.trim() }),
        }),
      });
      onCreated(name.trim());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not add this supplier.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Add supplier" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Name</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input"
            placeholder="Acme Supplies"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Phone (optional)</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Email (optional)</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Address (optional)</span>
          <input value={address} onChange={(e) => setAddress(e.target.value)} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Contact person (optional)</span>
          <input
            value={contactPerson}
            onChange={(e) => setContactPerson(e.target.value)}
            className="input"
            placeholder="Who to call about an order"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Payment terms (optional)</span>
          <input
            value={paymentTerms}
            onChange={(e) => setPaymentTerms(e.target.value)}
            className="input"
            placeholder="e.g. Net 30"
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
            {isSubmitting ? "Adding..." : "Add supplier"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
