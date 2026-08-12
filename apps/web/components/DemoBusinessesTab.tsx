"use client";

// Section 6.5: Super Admin "Demo Businesses" tab - trial tenants and any
// tenant that has ever been through the paid-access grant flow (including
// ones back in PENDING because their granted period lapsed - see
// admin.service.ts's sweepExpiredSubscriptions()). Approve/Suspend already
// existed for regular tenants (BusinessDetailClient.tsx); this tab's
// "Approve" equivalent is the calendar-driven Grant Access flow instead of
// the plain approveTenant(), since these tenants need real subscription
// dates, not just a status flip. Delete is new - soft-delete only, per the
// client's explicit decision (see Tenant.deletedAt's schema comment).
import { useCallback, useEffect, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  Ban,
  Trash2,
  AlertCircle,
  Loader2,
  Sparkles,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { daysUntil, isExpiringSoon } from "@/lib/expiry";
import type { DemoTenant, TenantStatus } from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import GrantAccessModal from "@/components/GrantAccessModal";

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

// Section 6.7: the paid case gets amber "expiring soon" styling once within
// 30 days of subscriptionEnd - the same threshold/math as the Owner
// Dashboard's banner and the All Businesses list's AccessBadge, via the
// shared lib/expiry.ts. Trial urgency isn't this section's scope (that's
// 6.3's already-planned expiry email), so the trial branch stays plain text.
function AccessSummary({ t }: { t: DemoTenant }) {
  if (t.subscriptionEnd) {
    const daysLeft = daysUntil(t.subscriptionEnd);
    const end = new Date(t.subscriptionEnd).toLocaleDateString();
    if (daysLeft < 0) return <span>Access ended {end}</span>;
    if (isExpiringSoon(t.subscriptionEnd)) {
      return <span className="badge-warning">Expiring in {daysLeft}d ({end})</span>;
    }
    return <span>Access until {end} ({daysLeft}d left)</span>;
  }
  if (t.trialEndsAt) {
    const daysLeft = daysUntil(t.trialEndsAt);
    return <span>{daysLeft > 0 ? `Trial — ${daysLeft}d left` : "Trial ended"}</span>;
  }
  return <span>—</span>;
}

export default function DemoBusinessesTab() {
  const [tenants, setTenants] = useState<DemoTenant[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null); // `${id}:${action}`
  const [grantTarget, setGrantTarget] = useState<DemoTenant | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DemoTenant | null>(null);
  const [grantConfirmation, setGrantConfirmation] = useState<{
    name: string;
    subscriptionStart: string;
    subscriptionEnd: string;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      setTenants(await apiFetch<DemoTenant[]>("/admin/tenants/demo"));
      setError(null);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 403
          ? "This area is restricted to platform administrators."
          : "Could not load demo businesses.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  async function handleSuspend(tenant: DemoTenant) {
    setPendingAction(`${tenant.id}:suspend`);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/admin/tenants/${tenant.id}/suspend`, { method: "PATCH" });
      setNotice(`${tenant.name} suspended. Its users can no longer sign in.`);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not suspend this business.");
    } finally {
      setPendingAction(null);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setPendingAction(`${deleteTarget.id}:delete`);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/admin/tenants/${deleteTarget.id}`, { method: "DELETE" });
      setNotice(`${deleteTarget.name} deleted. It no longer appears in any business list.`);
      setDeleteTarget(null);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not delete this business.");
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-6">
      {(notice || error) && (
        <div className="flex flex-col gap-2">
          {notice && (
            <p className="banner-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {notice}
            </p>
          )}
          {error && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}
        </div>
      )}

      <div className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-navy text-xs uppercase tracking-wide text-white">
            <tr>
              <th className="px-4 py-3">Business</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Access</th>
              <th className="px-4 py-3">Upgrade requested</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={5} className="px-4 py-8">
                  <Spinner label="Loading demo businesses..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && tenants.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-muted-text">
                  No trial or demo businesses right now.
                </td>
              </tr>
            )}
            {!isLoading &&
              tenants.map((t, i) => (
                <tr
                  key={t.id}
                  className={`border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-dark-text">{t.name}</td>
                  <td className="px-4 py-3">
                    <span className={statusBadgeClass(t.status)}>{t.status}</span>
                  </td>
                  <td className="px-4 py-3 text-muted-text">
                    <AccessSummary t={t} />
                  </td>
                  <td className="px-4 py-3 text-muted-text">
                    {t.upgradeRequestedAt ? (
                      <>
                        {new Date(t.upgradeRequestedAt).toLocaleDateString()}
                        {t.requestedAccessMonths ? ` (~${t.requestedAccessMonths}mo)` : ""}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setGrantTarget(t)}
                        disabled={pendingAction !== null}
                        className="btn-primary px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <CalendarDays className="h-3.5 w-3.5" />
                        Grant Access
                      </button>
                      {t.status !== "SUSPENDED" && (
                        <button
                          onClick={() => handleSuspend(t)}
                          disabled={pendingAction !== null}
                          className="btn-danger px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {pendingAction === `${t.id}:suspend` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Ban className="h-3.5 w-3.5" />
                          )}
                          Suspend
                        </button>
                      )}
                      <button
                        onClick={() => setDeleteTarget(t)}
                        disabled={pendingAction !== null}
                        className="btn-secondary px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {grantTarget && (
        <GrantAccessModal
          tenant={grantTarget}
          onClose={() => setGrantTarget(null)}
          onGranted={(granted) => {
            setGrantConfirmation({ name: grantTarget.name, ...granted });
            setGrantTarget(null);
            (async () => {
              await load();
            })();
          }}
        />
      )}

      {deleteTarget && (
        <Modal title={`Delete ${deleteTarget.name}?`} onClose={() => setDeleteTarget(null)}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-dark-text">
              This removes <strong>{deleteTarget.name}</strong> from every business list. Its
              records are kept (not permanently erased) and its users are immediately blocked
              from signing in. This can only be undone by a developer, not from this screen.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setDeleteTarget(null)} className="btn-secondary">
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={pendingAction !== null}
                className="btn-danger disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pendingAction === `${deleteTarget.id}:delete` ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {grantConfirmation && (
        <Modal title="Access Granted" onClose={() => setGrantConfirmation(null)}>
          <div className="flex flex-col items-center gap-3 py-2 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-success-bg">
              <Sparkles className="h-7 w-7 text-success" />
            </div>
            <p className="text-base font-semibold text-dark-text">{grantConfirmation.name}</p>
            <p className="text-sm text-muted-text">
              Granted access from{" "}
              <strong>{new Date(grantConfirmation.subscriptionStart).toLocaleDateString()}</strong>{" "}
              to{" "}
              <strong>{new Date(grantConfirmation.subscriptionEnd).toLocaleDateString()}</strong>.
            </p>
            <button onClick={() => setGrantConfirmation(null)} className="btn-primary mt-2">
              Done
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
