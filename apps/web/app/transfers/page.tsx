"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowLeft,
  PlusCircle,
  Truck,
  PackageCheck,
  XCircle,
  AlertCircle,
  ShieldAlert,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import type { Branch, StockTransfer, TransferStatus } from "@/lib/types";
import Spinner from "@/components/Spinner";
import AppBrand from "@/components/AppBrand";

const STATUS_LABELS: Record<"" | TransferStatus, string> = {
  "": "All statuses",
  PENDING: "Pending",
  IN_TRANSIT: "In transit",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

function statusBadgeClass(status: TransferStatus) {
  switch (status) {
    case "PENDING":
      return "badge-warning";
    case "IN_TRANSIT":
      return "badge-neutral";
    case "COMPLETED":
      return "badge-success";
    case "CANCELLED":
      return "badge-error";
  }
}

export default function TransfersListPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [status, setStatus] = useState<"" | TransferStatus>("");

  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const isPinned = Boolean(session?.user.branchId);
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
    if (!session) return;
    (async () => {
      await loadBranches();
    })();
  }, [session, loadBranches]);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (branchId) params.set("branchId", branchId);
      if (status) params.set("status", status);
      const qs = params.toString();
      setTransfers(await apiFetch<StockTransfer[]>(`/stock-transfers${qs ? `?${qs}` : ""}`));
      setError(null);
    } catch {
      setError("Could not load stock transfers.");
    } finally {
      setIsLoading(false);
    }
  }, [branchId, status]);

  useEffect(() => {
    if (!session || !branchesLoaded) return;
    (async () => {
      await load();
    })();
  }, [session, branchesLoaded, load]);

  async function handleAction(id: string, action: "dispatch" | "receive" | "cancel") {
    setActioningId(id);
    setActionError(null);
    try {
      await apiFetch(`/stock-transfers/${id}/${action}`, { method: "POST" });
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
          Only an admin or branch manager can view stock transfers.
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

  function canAct(t: StockTransfer) {
    if (session!.user.role === "ADMIN") return true;
    const branchId = session!.user.branchId;
    return Boolean(branchId) && (branchId === t.fromBranchId || branchId === t.toBranchId);
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <ArrowLeftRight className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Stock Transfers</h1>
            <p className="text-sm text-muted-text">
              {isPinned ? "Transfers involving your branch" : "All branches"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/transfers/new" className="btn-primary">
            <PlusCircle className="h-4 w-4" />
            New Transfer
          </Link>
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
              setStatus(e.target.value as "" | TransferStatus);
            }}
            className="input"
          >
            {(Object.keys(STATUS_LABELS) as ("" | TransferStatus)[]).map((s) => (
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
              <th className="px-4 py-3">Product</th>
              <th className="px-4 py-3">From</th>
              <th className="px-4 py-3">To</th>
              <th className="px-4 py-3 text-right">Quantity</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Initiated</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={7} className="px-4 py-8">
                  <Spinner label="Loading transfers..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && transfers.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted-text">
                  No stock transfers found.
                </td>
              </tr>
            )}
            {!isLoading &&
              transfers.map((t, i) => (
                <tr
                  key={t.id}
                  className={`border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-dark-text">
                    {t.product?.name ?? "Unknown product"}
                  </td>
                  <td className="px-4 py-3 text-muted-text">{t.fromBranch?.name ?? "—"}</td>
                  <td className="px-4 py-3 text-muted-text">{t.toBranch?.name ?? "—"}</td>
                  <td className="px-4 py-3 text-right text-dark-text">{t.quantity}</td>
                  <td className="px-4 py-3">
                    <span className={statusBadgeClass(t.status)}>{STATUS_LABELS[t.status]}</span>
                  </td>
                  <td className="px-4 py-3 text-muted-text">
                    {new Date(t.initiatedAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {canAct(t) && t.status === "PENDING" && (
                        <>
                          <button
                            disabled={actioningId === t.id}
                            onClick={() => handleAction(t.id, "dispatch")}
                            className="btn-secondary !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Truck className="h-3.5 w-3.5" />
                            Dispatch
                          </button>
                          <button
                            disabled={actioningId === t.id}
                            onClick={() => handleAction(t.id, "cancel")}
                            className="btn-danger !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        </>
                      )}
                      {canAct(t) && t.status === "IN_TRANSIT" && (
                        <>
                          <button
                            disabled={actioningId === t.id}
                            onClick={() => handleAction(t.id, "receive")}
                            className="btn-secondary !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <PackageCheck className="h-3.5 w-3.5" />
                            Receive
                          </button>
                          <button
                            disabled={actioningId === t.id}
                            onClick={() => handleAction(t.id, "cancel")}
                            className="btn-danger !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        </>
                      )}
                      {(t.status === "COMPLETED" || t.status === "CANCELLED" || !canAct(t)) &&
                        t.status !== "PENDING" &&
                        t.status !== "IN_TRANSIT" && <span className="text-muted-text">—</span>}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
