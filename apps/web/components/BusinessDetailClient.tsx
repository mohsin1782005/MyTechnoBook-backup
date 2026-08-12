"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Store,
  Monitor,
  CheckCircle2,
  Ban,
  AlertCircle,
  Loader2,
  Globe,
  CalendarDays,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import type { TenantDetail, TenantStatus } from "@/lib/types";
import Spinner from "@/components/Spinner";
import DashboardLayout from "@/components/DashboardLayout";

function statusBadgeClass(status: TenantStatus) {
  switch (status) {
    case "ACTIVE":
      return "badge-success";
    case "PENDING":
      return "badge-warning";
    case "SUSPENDED":
    default:
      return "badge-error";
  }
}

export default function BusinessDetailClient({ tenantId }: { tenantId: string }) {
  const session = useRequireSession();
  const router = useRouter();

  const [tenant, setTenant] = useState<TenantDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<"approve" | "suspend" | null>(null);

  // No synchronous setState before the first await (same constraint as the dashboards).
  const load = useCallback(async () => {
    try {
      setTenant(await apiFetch<TenantDetail>(`/admin/tenants/${tenantId}`));
      setError(null);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 404
          ? "Business not found."
          : e instanceof ApiError && e.status === 403
            ? "This area is restricted to platform administrators."
            : "Could not load this business.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    if (!session) return;
    (async () => {
      await load();
    })();
  }, [session, load]);

  async function handleStatusChange(action: "approve" | "suspend") {
    setPendingAction(action);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/admin/tenants/${tenantId}/${action}`, { method: "PATCH" });
      setNotice(
        action === "approve"
          ? "Business approved. Its chart of accounts has been seeded and the owner notified."
          : "Business suspended. Its users can no longer sign in.",
      );
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : `Could not ${action} this business.`);
    } finally {
      setPendingAction(null);
    }
  }

  if (!session) return null;

  // Matches the list screen: a clear refusal rather than an empty-looking business page.
  if (session.user.role !== "SUPER_ADMIN") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-error-bg">
          <Building2 className="h-7 w-7 text-error" />
        </div>
        <h1 className="text-xl font-semibold text-navy">Restricted area</h1>
        <p className="max-w-sm text-center text-sm text-muted-text">
          The platform administration area is only available to YourPOS platform
          administrators.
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
      <div className="flex flex-1 items-center justify-center py-20">
        <Spinner label="Loading business..." />
      </div>
    );
  }

  if (error && !tenant) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 py-20">
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
        <button onClick={() => router.push("/super-admin")} className="btn-secondary">
          <ArrowLeft className="h-4 w-4" />
          Back to all businesses
        </button>
      </div>
    );
  }

  if (!tenant) return null;

  const tillCount = tenant.branches.reduce((sum, b) => sum + (b.tills?.length ?? 0), 0);

  return (
    <DashboardLayout session={session}>
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
      <button
        onClick={() => router.push("/super-admin")}
        className="flex items-center gap-1.5 self-start text-sm text-muted-text transition-colors duration-150 hover:text-teal"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to All Businesses
      </button>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <Building2 className="h-6 w-6 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold text-navy">{tenant.name}</h1>
              <span className={statusBadgeClass(tenant.status)}>{tenant.status}</span>
            </div>
            <p className="flex items-center gap-3 text-sm text-muted-text">
              <span className="flex items-center gap-1">
                <Globe className="h-3.5 w-3.5" />
                {tenant.subdomain}.yourpos.com
              </span>
              <span className="flex items-center gap-1">
                <CalendarDays className="h-3.5 w-3.5" />
                Registered {new Date(tenant.createdAt).toLocaleDateString()}
              </span>
            </p>
          </div>
        </div>
      </div>

      {error && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}
      {notice && (
        <p className="banner-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-5">
        <SummaryCard label="Status" value={tenant.status} />
        <SummaryCard label="Currency" value={tenant.currency} />
        <SummaryCard label="Branches" value={String(tenant.branches.length)} />
        <SummaryCard label="Tills" value={String(tillCount)} />
        {/* Section 6.6: wires the existing subscriptionEnd field into the UI -
            null for trial/never-granted tenants, so "—" here is a genuine
            "none", not an error being hidden. */}
        <SummaryCard
          label="Access Until"
          value={
            tenant.subscriptionEnd
              ? new Date(tenant.subscriptionEnd).toLocaleDateString()
              : "—"
          }
        />
      </div>

      <div className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h2 className="text-base font-semibold text-navy">Account status</h2>
          <p className="text-sm text-muted-text">
            {tenant.status === "ACTIVE"
              ? "This business is live. Suspending blocks all of its users from signing in."
              : tenant.status === "PENDING"
                ? "Awaiting approval. Approving seeds the chart of accounts and emails the owner."
                : "Suspended. Approving restores access for its users."}
          </p>
        </div>
        <div className="flex gap-2">
          {tenant.status !== "ACTIVE" && (
            <button
              onClick={() => handleStatusChange("approve")}
              disabled={pendingAction !== null}
              className="btn-primary"
            >
              {pendingAction === "approve" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Approve
            </button>
          )}
          {tenant.status !== "SUSPENDED" && (
            <button
              onClick={() => handleStatusChange("suspend")}
              disabled={pendingAction !== null}
              className="btn-danger"
            >
              {pendingAction === "suspend" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Ban className="h-4 w-4" />
              )}
              Suspend
            </button>
          )}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-100 bg-light-grey px-5 py-3">
          <h2 className="flex items-center gap-2 text-sm font-medium text-navy">
            <Store className="h-4 w-4" />
            Branches ({tenant.branches.length})
          </h2>
          {/* Read-only on purpose: a business sets up its own branches and tills from
              the owner dashboard. The platform view is for oversight, not operations. */}
          <span className="text-xs text-muted-text">
            Managed by the business owner
          </span>
        </div>

        {tenant.branches.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-muted-text">
            This business has not set up any branches yet.
          </div>
        ) : (
          tenant.branches.map((branch, i) => (
            <div
              key={branch.id}
              className={`border-t border-zinc-100 px-5 py-4 transition-colors duration-150 hover:bg-light-grey first:border-t-0 ${
                i % 2 === 1 ? "bg-light-grey/40" : ""
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-medium text-dark-text">{branch.name}</p>
                  <p className="text-sm text-muted-text">{branch.location || "No location set"}</p>
                </div>
                <span className="badge-neutral">
                  {branch.tills?.length ?? 0} till{(branch.tills?.length ?? 0) === 1 ? "" : "s"}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {(branch.tills?.length ?? 0) === 0 ? (
                  <span className="text-sm text-muted-text">No tills yet.</span>
                ) : (
                  branch.tills.map((till) => (
                    <span
                      key={till.id}
                      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-sm text-dark-text transition-colors duration-150 hover:border-teal hover:text-teal"
                    >
                      <Monitor className="h-3.5 w-3.5 text-muted-text" />
                      {till.label}
                    </span>
                  ))
                )}
              </div>
            </div>
          ))
        )}
      </div>

    </div>
    </DashboardLayout>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-4 transition-shadow duration-150 hover:shadow-md">
      <p className="text-sm text-muted-text">{label}</p>
      <p className="truncate text-xl font-bold text-navy">{value}</p>
    </div>
  );
}
