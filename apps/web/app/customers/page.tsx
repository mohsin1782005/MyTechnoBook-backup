"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Users,
  PlusCircle,
  AlertCircle,
  Search,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  UploadCloud,
  Sparkles,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/currency";
import { isInTrial } from "@/lib/trial";
import type { StoredSession } from "@/lib/auth";
import type { Customer, PaginatedCustomers } from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import DashboardLayout from "@/components/DashboardLayout";
import InlineEditableNumber from "@/components/InlineEditableNumber";
import CsvImportModal from "@/components/CsvImportModal";
import UpgradeRequestModal from "@/components/UpgradeRequestModal";

export default function CustomersListPage() {
  const session = useRequireSession();
  if (!session) return null;
  return (
    <DashboardLayout session={session}>
      <CustomersContent session={session} />
    </DashboardLayout>
  );
}

// Section 7: pulled out so POS's "Customers" popup can render this exact
// screen inside a Modal instead of navigating away. List/search/create only -
// clicking a customer row still does a real navigation to /customers/[id]
// (leaving POS) rather than nesting Customer Detail's ledger/loyalty/gift-card
// tabs inside another modal, by design decision.
export function CustomersContent({ session }: { session: StoredSession }) {
  const router = useRouter();

  const [search, setSearch] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  // Never hardcoded - comes back from the API's response, same convention as
  // /products (UI-HIGH-02: this list used to load all rows in one call with
  // client-side filtering on top, which didn't scale past a few hundred).
  const [pageSize, setPageSize] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isUpgradeOpen, setIsUpgradeOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const canCreate = session.user.role === "ADMIN" || session.user.role === "MANAGER";
  // Tier 4 #3: mirrors the backend's @BlockedDuringTrial('Customer Import') -
  // the rest of this screen (list, search, Add Customer) stays fully usable
  // during a trial, only the bulk-import action is gated, same "soft upsell,
  // not a silent block" stance as Product CSV Bulk Import's own page.
  const trialBlocksImport = isInTrial();

  // Same out-of-order-response guard as Product Catalog/POS search.
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  async function fetchCustomers(query: string, pageToFetch: number) {
    const requestId = ++requestIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const params = new URLSearchParams();
      if (query) params.set("search", query);
      params.set("page", String(pageToFetch));
      const result = await apiFetch<PaginatedCustomers>(
        `/customers?${params.toString()}`,
        { signal: controller.signal },
      );
      if (requestId !== requestIdRef.current) return;
      setCustomers(result.data);
      setTotal(result.total);
      setPageSize(result.pageSize);
      setError(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (requestId !== requestIdRef.current) return;
      setError("Could not load customers.");
    } finally {
      if (requestId === requestIdRef.current) setIsLoading(false);
    }
  }

  // UI-HIGH-05: updates the row in place rather than a full refetch.
  async function handleInlineCreditLimitSave(customerId: string, creditLimit: number) {
    const updated = await apiFetch<Customer>(`/customers/${customerId}`, {
      method: "PATCH",
      body: JSON.stringify({ creditLimit }),
    });
    setCustomers((prev) => prev.map((c) => (c.id === customerId ? updated : c)));
  }

  // Initial load, and reload whenever the page changes (Prev/Next).
  useEffect(() => {
    (async () => {
      await fetchCustomers(search, page);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  // Live/debounced search: fires ~300ms after the user stops typing, same
  // pattern as Product Catalog. Skips its first run since the mount-load
  // effect above already covers the initial fetch.
  const skipNextDebounce = useRef(true);
  useEffect(() => {
    if (skipNextDebounce.current) {
      skipNextDebounce.current = false;
      return;
    }
    const timeoutId = setTimeout(() => {
      setIsLoading(true);
      setPage(1);
      fetchCustomers(search, 1);
    }, 300);
    return () => clearTimeout(timeoutId);
  }, [search]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <Users className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Customers</h1>
            <p className="text-sm text-muted-text">{total} customers</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canCreate && (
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
          )}
          {canCreate && (
            <button onClick={() => setIsCreateOpen(true)} className="btn-primary">
              <PlusCircle className="h-4 w-4" />
              Add customer
            </button>
          )}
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
            {!isLoading && !error && customers.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-text">
                  {search ? `No customers match "${search}".` : "No customers yet."}
                </td>
              </tr>
            )}
            {!isLoading &&
              customers.map((c, i) => (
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
                    {canCreate ? (
                      <div className="flex justify-end">
                        <InlineEditableNumber
                          value={Number(c.creditLimit)}
                          formatDisplay={(n) => formatCurrency(n)}
                          onSave={(n) => handleInlineCreditLimitSave(c.id, n)}
                          label={`credit limit for ${c.name}`}
                        />
                      </div>
                    ) : (
                      formatCurrency(c.creditLimit)
                    )}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {!isLoading && total > 0 && (
        <div className="flex items-center justify-between text-sm text-muted-text">
          <span>
            Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}{" "}
            customers
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setIsLoading(true);
                setPage((p) => Math.max(1, p - 1));
              }}
              disabled={page <= 1}
              className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </button>
            <span>
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => {
                setIsLoading(true);
                setPage((p) => Math.min(totalPages, p + 1));
              }}
              disabled={page >= totalPages}
              className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {isCreateOpen && (
        <CreateCustomerModal
          onClose={() => setIsCreateOpen(false)}
          onCreated={async (name) => {
            setIsCreateOpen(false);
            setNotice(`${name} added.`);
            setIsLoading(true);
            setPage(1);
            await fetchCustomers(search, 1);
          }}
        />
      )}

      {isImportOpen && (
        <CsvImportModal
          title="Import customers"
          endpoint="/customers/import"
          expectedColumnsNote="Expected columns: name (required), phone, idNumber, address, creditLimit (optional, defaults to 0). Every valid row creates a new customer - same as adding them one at a time, just from a file."
          onClose={() => setIsImportOpen(false)}
          onImported={async () => {
            setIsLoading(true);
            setPage(1);
            await fetchCustomers(search, 1);
          }}
        />
      )}

      {isUpgradeOpen && (
        <UpgradeRequestModal
          tenantId={session.user.tenantId!}
          title="Unlock Customer Import"
          pitch="Bulk-import your existing customer list from a CSV file instead of adding them one at a time. Unlock it with Full Access."
          onClose={() => setIsUpgradeOpen(false)}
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
  const [address, setAddress] = useState("");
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
          ...(address.trim() && { address: address.trim() }),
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
          <span className="text-sm font-medium text-dark-text">Address (optional)</span>
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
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
