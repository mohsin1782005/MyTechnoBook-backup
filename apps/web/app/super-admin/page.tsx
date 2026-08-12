"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  Search,
  Building2,
  AlertCircle,
  ChevronRight,
  ArrowLeft,
  Sparkles,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import { daysUntil, isExpiringSoon } from "@/lib/expiry";
import type { TenantStatus, TenantSummary } from "@/lib/types";
import Spinner from "@/components/Spinner";
import DashboardLayout from "@/components/DashboardLayout";
import DemoBusinessesTab from "@/components/DemoBusinessesTab";

type StatusFilter = "ALL" | TenantStatus;
type Tab = "all" | "demo";

const STATUS_LABELS: Record<StatusFilter, string> = {
  ALL: "All statuses",
  PENDING: "Pending approval",
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
};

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

export default function AllBusinessesPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<Tab>("all");

  // No synchronous setState before the first await, so this can be called from an
  // effect without tripping react-hooks/set-state-in-effect.
  const load = useCallback(async () => {
    try {
      setTenants(await apiFetch<TenantSummary[]>("/admin/tenants"));
      setError(null);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 403
          ? "This area is restricted to platform administrators."
          : "Could not load businesses.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    (async () => {
      await load();
    })();
  }, [session, load]);

  // Filtering is client-side: GET /admin/tenants takes no query parameters, and the
  // platform tenant count is small enough that paging it server-side isn't warranted yet.
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return tenants.filter((t) => {
      if (statusFilter !== "ALL" && t.status !== statusFilter) return false;
      if (!term) return true;
      return t.name.toLowerCase().includes(term) || t.subdomain.toLowerCase().includes(term);
    });
  }, [tenants, statusFilter, search]);

  const counts = useMemo(
    () => ({
      total: tenants.length,
      pending: tenants.filter((t) => t.status === "PENDING").length,
      active: tenants.filter((t) => t.status === "ACTIVE").length,
      suspended: tenants.filter((t) => t.status === "SUSPENDED").length,
    }),
    [tenants],
  );

  if (!session) return null;

  // Non-platform admins get a clear refusal rather than the dashboard chrome with an
  // error tucked inside it - zeroed stat cards next to "No businesses registered yet"
  // reads as "there are none", which is not what happened.
  if (session.user.role !== "SUPER_ADMIN") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-error-bg">
          <ShieldCheck className="h-7 w-7 text-error" />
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

  return (
    <DashboardLayout session={session}>
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <ShieldCheck className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">
              {tab === "all" ? "All Businesses" : "Demo Businesses"}
            </h1>
            <p className="text-sm text-muted-text">
              {session.user.name} · Platform administrator
            </p>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 gap-1 border-b border-zinc-200">
        <TabButton active={tab === "all"} onClick={() => setTab("all")} icon={<Building2 className="h-4 w-4" />}>
          All Businesses
        </TabButton>
        <TabButton active={tab === "demo"} onClick={() => setTab("demo")} icon={<Sparkles className="h-4 w-4" />}>
          Demo Businesses
        </TabButton>
      </div>

      {tab === "demo" && <DemoBusinessesTab />}

      {tab === "all" && (
      <>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard label="Total" value={counts.total} />
        <StatCard label="Pending" value={counts.pending} tone="warning" />
        <StatCard label="Active" value={counts.active} tone="success" />
        <StatCard label="Suspended" value={counts.suspended} tone="error" />
      </div>

      <div className="card flex flex-wrap items-end gap-4 p-5">
        <label className="flex min-w-64 flex-1 flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Search</span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Business name or subdomain..."
              className="input w-full pl-9"
            />
          </div>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Status</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="input"
          >
            {(Object.keys(STATUS_LABELS) as StatusFilter[]).map((s) => (
              <option key={s} value={s}>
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
              <th className="px-4 py-3">Business</th>
              <th className="px-4 py-3">Subdomain</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Plan</th>
              <th className="px-4 py-3">Access</th>
              <th className="px-4 py-3">Currency</th>
              <th className="px-4 py-3">Registered</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={8} className="px-4 py-8">
                  <Spinner label="Loading businesses..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && visible.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-muted-text">
                  {tenants.length === 0
                    ? "No businesses registered yet."
                    : "No businesses match these filters."}
                </td>
              </tr>
            )}
            {!isLoading &&
              visible.map((t, i) => (
                <tr
                  key={t.id}
                  className={`group border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                  }`}
                >
                  <td className="px-4 py-3">
                    <Link
                      href={`/super-admin/${t.id}`}
                      className="flex items-center gap-2 font-medium text-dark-text transition-colors duration-150 group-hover:text-teal"
                    >
                      <Building2 className="h-4 w-4 text-muted-text transition-colors duration-150 group-hover:text-teal" />
                      {t.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-muted-text">{t.subdomain}</td>
                  <td className="px-4 py-3">
                    <span className={statusBadgeClass(t.status)}>{t.status}</span>
                  </td>
                  <td className="px-4 py-3 text-muted-text">{t.planName ?? "—"}</td>
                  <td className="px-4 py-3">
                    <AccessBadge subscriptionEnd={t.subscriptionEnd} />
                  </td>
                  <td className="px-4 py-3 text-muted-text">{t.currency}</td>
                  <td className="px-4 py-3 text-muted-text">
                    {new Date(t.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/super-admin/${t.id}`}
                      className="inline-flex items-center gap-1 text-sm font-medium text-teal opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                    >
                      Manage
                      <ChevronRight className="h-4 w-4" />
                    </Link>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      </>
      )}
    </div>
    </DashboardLayout>
  );
}

// Section 6.6/6.7: "Paid" badge wiring the existing subscriptionEnd field
// into the All Businesses list, with 6.7's amber "expiring in Xd" styling
// once within 30 days of that date. Null for trial tenants and any tenant
// that's never been through the grant flow - a genuine "none", not hidden
// data, so it stays a plain dash rather than a badge.
function AccessBadge({ subscriptionEnd }: { subscriptionEnd: string | null }) {
  if (!subscriptionEnd) return <span className="text-muted-text">—</span>;

  if (isExpiringSoon(subscriptionEnd)) {
    const days = daysUntil(subscriptionEnd);
    return (
      <span className="badge-warning">
        Expiring in {days}d ({new Date(subscriptionEnd).toLocaleDateString()})
      </span>
    );
  }

  return (
    <span className="badge-success">
      Paid until {new Date(subscriptionEnd).toLocaleDateString()}
    </span>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors duration-150 ${
        active
          ? "border-teal text-teal"
          : "border-transparent text-muted-text hover:text-dark-text"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

function StatCard({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: number;
  tone?: "neutral" | "success" | "warning" | "error";
}) {
  const toneClass = {
    neutral: "text-navy",
    success: "text-success",
    warning: "text-warning",
    error: "text-error",
  }[tone];

  return (
    <div className="card p-4 transition-shadow duration-150 hover:shadow-md">
      <p className="text-sm text-muted-text">{label}</p>
      <p className={`text-2xl font-bold ${toneClass}`}>{value}</p>
    </div>
  );
}
