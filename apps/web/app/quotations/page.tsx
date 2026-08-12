"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, ArrowLeft, PlusCircle, AlertCircle, ShieldAlert } from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import type { StoredSession } from "@/lib/auth";
import type { Branch, QuotationStatus, QuotationWithItems } from "@/lib/types";
import { formatCurrency } from "@/lib/currency";
import Spinner from "@/components/Spinner";
import DashboardLayout from "@/components/DashboardLayout";

const STATUS_LABELS: Record<"" | QuotationStatus, string> = {
  "": "All statuses",
  DRAFT: "Draft",
  SENT: "Sent",
  CONVERTED: "Converted",
  EXPIRED: "Expired",
};

const STATUS_BADGE: Record<QuotationStatus, string> = {
  DRAFT: "badge-neutral",
  SENT: "badge-warning",
  CONVERTED: "badge-success",
  EXPIRED: "badge-error",
};

export default function QuotationsListPage() {
  const session = useRequireSession();
  const router = useRouter();

  if (!session) return null;

  // The full /quotations route stays ADMIN/MANAGER-only, same as before -
  // a Cashier's own path to their quotations is POS's "My Quotations" popup
  // (Section 14.1), which renders QuotationsContent directly without going
  // through this route or this check at all.
  if (session.user.role !== "ADMIN" && session.user.role !== "MANAGER") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-error-bg">
          <ShieldAlert className="h-7 w-7 text-error" />
        </div>
        <h1 className="text-xl font-semibold text-navy">Restricted area</h1>
        <p className="max-w-sm text-center text-sm text-muted-text">
          Only an admin or branch manager can view the quotations list.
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
      <QuotationsContent session={session} />
    </DashboardLayout>
  );
}

// Section 7 / 14.1: pulled out so POS's "My Quotations" popup can render this
// exact screen inside a Modal instead of navigating away. Takes `session` as
// a prop rather than calling useRequireSession() itself, same reasoning as
// the other popup conversions. No role check in here - the full-page
// wrapper above still gates ADMIN/MANAGER-only for direct navigation; the
// data itself is what changes per role (GET /quotations scopes a CASHIER
// caller to their own quotations server-side, see quotations.controller.ts).
export function QuotationsContent({ session }: { session: StoredSession }) {
  const router = useRouter();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [status, setStatus] = useState<"" | QuotationStatus>("");

  const [quotations, setQuotations] = useState<QuotationWithItems[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Section 1.2: a branch-pinned Manager or Cashier gets no picker at all,
  // same pattern as Orders/Transfers/Returns/Purchase Orders - the API pins
  // their results to their branch when branchId is omitted.
  const isPinned = Boolean(session.user.branchId);
  const canChooseBranch = !isPinned;

  const loadBranches = useCallback(async () => {
    try {
      setBranches(await apiFetch<Branch[]>("/branches"));
    } catch {
      // Non-fatal: the list still works, just without a branch filter.
    } finally {
      setBranchesLoaded(true);
    }
  }, []);

  useEffect(() => {
    (async () => {
      await loadBranches();
    })();
  }, [loadBranches]);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (branchId) params.set("branchId", branchId);
      if (status) params.set("status", status);
      const qs = params.toString();
      setQuotations(
        await apiFetch<QuotationWithItems[]>(`/quotations${qs ? `?${qs}` : ""}`),
      );
      setError(null);
    } catch {
      setError("Could not load quotations.");
    } finally {
      setIsLoading(false);
    }
  }, [branchId, status]);

  useEffect(() => {
    if (!branchesLoaded) return;
    (async () => {
      await load();
    })();
  }, [branchesLoaded, load]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <FileText className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Quotations</h1>
            <p className="text-sm text-muted-text">Quotes built for customers, not yet sold</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/quotations/new" className="btn-primary">
            <PlusCircle className="h-4 w-4" />
            New Quotation
          </Link>
        </div>
      </div>

      <div className="card flex flex-wrap items-end gap-4 p-5">
        {canChooseBranch && (
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Branch</span>
            <select
              value={branchId}
              onChange={(e) => {
                setIsLoading(true);
                setBranchId(e.target.value);
              }}
              className="input"
            >
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Status</span>
          <select
            value={status}
            onChange={(e) => {
              setIsLoading(true);
              setStatus(e.target.value as "" | QuotationStatus);
            }}
            className="input"
          >
            {(Object.keys(STATUS_LABELS) as ("" | QuotationStatus)[]).map((s) => (
              <option key={s || "all"} value={s}>
                {STATUS_LABELS[s]}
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

      <div className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-navy text-xs uppercase tracking-wide text-white">
            <tr>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Items</th>
              <th className="px-4 py-3 text-right">Total</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Created</th>
              <th className="w-8 px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={6} className="px-4 py-8">
                  <Spinner label="Loading quotations..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && quotations.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-text">
                  No quotations found.
                </td>
              </tr>
            )}
            {!isLoading &&
              quotations.map((q, i) => {
                const itemCount = q.items?.reduce((s, it) => s + it.quantity, 0) ?? 0;
                return (
                  <tr
                    key={q.id}
                    onClick={() => router.push(`/quotations/${q.id}`)}
                    className={`cursor-pointer border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                      i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                    }`}
                  >
                    <td className="px-4 py-3 font-medium text-dark-text">
                      {q.customer?.name ?? "Walk-in / no customer"}
                    </td>
                    <td className="px-4 py-3 text-muted-text">{itemCount}</td>
                    <td className="px-4 py-3 text-right font-medium text-navy">
                      {formatCurrency(q.totalAmount)}
                    </td>
                    <td className="px-4 py-3">
                      <span className={STATUS_BADGE[q.status]}>{STATUS_LABELS[q.status]}</span>
                    </td>
                    <td className="px-4 py-3 text-muted-text">
                      {new Date(q.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right text-muted-text">→</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
