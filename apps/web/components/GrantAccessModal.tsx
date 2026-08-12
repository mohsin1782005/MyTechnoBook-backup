"use client";

// Section 6.5: Super Admin's calendar-driven grant, from the Demo
// Businesses tab. Full date-picker flexibility, independent of whatever
// months figure the business owner originally requested (6.4) - that
// figure only seeds sensible defaults here, it's never binding.
import { useState } from "react";
import { AlertCircle } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import Modal from "@/components/Modal";
import type { DemoTenant } from "@/lib/types";

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

function defaultEndDate(start: Date, months: number | null) {
  const end = new Date(start);
  end.setMonth(end.getMonth() + (months ?? 12));
  return end;
}

export default function GrantAccessModal({
  tenant,
  onClose,
  onGranted,
}: {
  tenant: DemoTenant;
  onClose: () => void;
  onGranted: (granted: { subscriptionStart: string; subscriptionEnd: string }) => void;
}) {
  const today = new Date();
  // Section 6.8: renewing a still-active tenant defaults to starting right
  // where its current period ends - no gap, no overlap. A first-ever grant
  // (or renewing something that's already lapsed) has no future end date to
  // extend from, so it falls back to today, same as before. Either default
  // is freely editable - this is a starting point, not a constraint.
  const currentEnd = tenant.subscriptionEnd ? new Date(tenant.subscriptionEnd) : null;
  const defaultStart = currentEnd && currentEnd > today ? currentEnd : today;
  const [startDate, setStartDate] = useState(isoDate(defaultStart));
  const [endDate, setEndDate] = useState(
    isoDate(defaultEndDate(defaultStart, tenant.requestedAccessMonths)),
  );
  const [planName, setPlanName] = useState(tenant.planName ?? "");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    setIsSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/admin/tenants/${tenant.id}/grant-access`, {
        method: "PATCH",
        body: JSON.stringify({
          subscriptionStart: startDate,
          subscriptionEnd: endDate,
          planName: planName.trim() || undefined,
        }),
      });
      onGranted({ subscriptionStart: startDate, subscriptionEnd: endDate });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not grant access.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title={`Grant Access — ${tenant.name}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {tenant.requestedAccessMonths && (
          <p className="banner-warning">
            Requested roughly {tenant.requestedAccessMonths} months on{" "}
            {tenant.upgradeRequestedAt
              ? new Date(tenant.upgradeRequestedAt).toLocaleDateString()
              : "—"}
            . Dates below default to that, but can be set freely.
          </p>
        )}

        <div className="flex gap-4">
          <label className="flex flex-1 flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Access start</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input"
            />
          </label>
          <label className="flex flex-1 flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Access end</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="input"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Plan name (optional)</span>
          <input
            type="text"
            value={planName}
            onChange={(e) => setPlanName(e.target.value)}
            placeholder="e.g. Enterprise"
            className="input"
          />
        </label>

        {error && (
          <p className="banner-error">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={isSubmitting || !startDate || !endDate}
            className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? "Granting..." : "Grant Access"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
