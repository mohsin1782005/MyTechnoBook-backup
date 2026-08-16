"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  History,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ArrowLeft,
  ShieldAlert,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import type { AuditLogEntry, PaginatedAuditLog } from "@/lib/types";
import Spinner from "@/components/Spinner";
import DashboardLayout from "@/components/DashboardLayout";

const ACTION_LABELS: Record<string, string> = {
  TENANT_APPROVED: "Business approved",
  TENANT_SUSPENDED: "Business suspended",
  ORDER_VOIDED: "Order voided",
  STAFF_DEACTIVATED: "Staff deactivated",
  // Section 2 (Ex-Staff): distinct from STAFF_DEACTIVATED above.
  STAFF_DELETED: "Staff deleted",
  JOURNAL_CORRECTION: "Journal correction posted",
  // Audit-trail expansion (Tier 2/3 #2): every action added in this pass -
  // see the individual services' "Audit-trail expansion" comments for why
  // each one was picked.
  RETURN_COMPLETED: "Return completed",
  CUSTOMER_LEDGER_CORRECTION: "Customer ledger correction posted",
  PURCHASE_ORDER_RECEIVED: "Purchase order received",
  PURCHASE_ORDER_CANCELLED: "Purchase order cancelled",
  CHEQUE_CLEARED: "Cheque cleared",
  CHEQUE_BOUNCED: "Cheque bounced",
  TAX_RATE_DELETED: "Tax rate deleted",
  PRODUCT_DELETED: "Product deleted",
  TENANT_FEATURES_CHANGED: "Feature toggles changed",
  TENANT_CURRENCY_CHANGED: "Currency changed",
  TENANT_LOYALTY_RATES_CHANGED: "Loyalty rates changed",
  STAFF_INVITED: "Staff invited",
  STAFF_REACTIVATED: "Staff reactivated",
  FIXED_ASSET_DISPOSED: "Fixed asset disposed",
  OPENING_BALANCE_RECORDED: "Opening balance recorded",
};

const ACTION_BADGE: Record<string, string> = {
  TENANT_APPROVED: "badge-success",
  TENANT_SUSPENDED: "badge-error",
  ORDER_VOIDED: "badge-error",
  STAFF_DEACTIVATED: "badge-warning",
  STAFF_DELETED: "badge-error",
  JOURNAL_CORRECTION: "badge-neutral",
  // Reversal/destructive actions read as errors, config/manual-override
  // actions as neutral, and positive additions as success - same grouping
  // logic as the original five above.
  RETURN_COMPLETED: "badge-error",
  CUSTOMER_LEDGER_CORRECTION: "badge-neutral",
  PURCHASE_ORDER_RECEIVED: "badge-neutral",
  PURCHASE_ORDER_CANCELLED: "badge-warning",
  CHEQUE_CLEARED: "badge-neutral",
  CHEQUE_BOUNCED: "badge-error",
  TAX_RATE_DELETED: "badge-error",
  PRODUCT_DELETED: "badge-error",
  TENANT_FEATURES_CHANGED: "badge-neutral",
  TENANT_CURRENCY_CHANGED: "badge-neutral",
  TENANT_LOYALTY_RATES_CHANGED: "badge-neutral",
  STAFF_INVITED: "badge-success",
  STAFF_REACTIVATED: "badge-success",
  FIXED_ASSET_DISPOSED: "badge-error",
  OPENING_BALANCE_RECORDED: "badge-neutral",
};

// LOW-01: read-only view of the audit_logs table - see AuditLogService for
// what gets written (tenant approvals/suspensions, order voids, staff
// deactivations, journal corrections, and the Tier 2/3 #2 expansion above)
// and why. Any action string not in these maps still renders fine (falls
// back to the raw action name + a neutral badge, see below) - these maps
// are a display nicety, not a completeness gate.
export default function AuditLogPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async (pageToFetch: number) => {
    try {
      const result = await apiFetch<PaginatedAuditLog>(`/audit-log?page=${pageToFetch}`);
      setEntries(result.data);
      setTotal(result.total);
      setPageSize(result.pageSize);
      setError(null);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 403
          ? "The audit log is restricted to business admins."
          : "Could not load the audit log.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    (async () => {
      await load(page);
    })();
  }, [session, page, load]);

  if (!session) return null;

  if (session.user.role !== "ADMIN" && session.user.role !== "SUPER_ADMIN") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-error-bg">
          <ShieldAlert className="h-7 w-7 text-error" />
        </div>
        <h1 className="text-xl font-semibold text-navy">Restricted area</h1>
        <p className="max-w-sm text-center text-sm text-muted-text">
          The audit log is only available to business admins and platform administrators.
        </p>
        <button onClick={() => router.push(dashboardPathForRole(session.user.role))} className="btn-secondary">
          <ArrowLeft className="h-4 w-4" />
          Back to your dashboard
        </button>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <DashboardLayout session={session}>
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <History className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Audit Log</h1>
            <p className="text-sm text-muted-text">
              {session.user.role === "SUPER_ADMIN"
                ? "Privileged actions across every business"
                : "Privileged actions for your business"}
            </p>
          </div>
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
                <th className="w-8 px-4 py-3" />
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Record</th>
                <th className="px-4 py-3">When</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={5} className="px-4 py-8">
                    <Spinner label="Loading audit log..." />
                  </td>
                </tr>
              )}
              {!isLoading && !error && entries.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted-text">
                    No privileged actions recorded yet.
                  </td>
                </tr>
              )}
              {!isLoading &&
                entries.map((entry, i) => {
                  const expanded = expandedId === entry.id;
                  return (
                    <Fragment key={entry.id}>
                      <tr
                        onClick={() => setExpandedId(expanded ? null : entry.id)}
                        className={`cursor-pointer border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                          i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                        }`}
                      >
                        <td className="px-4 py-3 text-muted-text">
                          <ChevronDown
                            className={`h-4 w-4 transition-transform duration-150 ${expanded ? "rotate-180" : ""}`}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <span className={ACTION_BADGE[entry.action] ?? "badge-neutral"}>
                            {ACTION_LABELS[entry.action] ?? entry.action}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-dark-text">
                          {entry.actor?.name ?? "Unknown user"}
                          {entry.actor?.email && (
                            <span className="ml-1 text-xs text-muted-text">({entry.actor.email})</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-muted-text">
                          {entry.tableName} · {entry.recordId.slice(0, 8)}
                        </td>
                        <td className="px-4 py-3 text-muted-text">
                          {new Date(entry.createdAt).toLocaleString()}
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="border-t border-zinc-100 bg-light-grey/40">
                          <td colSpan={5} className="px-4 py-3">
                            <div className="grid grid-cols-2 gap-4 text-xs">
                              <div>
                                <p className="mb-1 font-semibold text-muted-text">Before</p>
                                <pre className="overflow-x-auto rounded bg-white p-2 text-dark-text">
                                  {entry.oldData ? JSON.stringify(entry.oldData, null, 2) : "—"}
                                </pre>
                              </div>
                              <div>
                                <p className="mb-1 font-semibold text-muted-text">After</p>
                                <pre className="overflow-x-auto rounded bg-white p-2 text-dark-text">
                                  {entry.newData ? JSON.stringify(entry.newData, null, 2) : "—"}
                                </pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
            </tbody>
          </table>
        </div>

        {!isLoading && total > 0 && (
          <div className="flex items-center justify-between text-sm text-muted-text">
            <span>
              Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total} entries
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
      </div>
    </DashboardLayout>
  );
}
