"use client";

// Section 6.4: shared "Request Upgrade" flow with a rough duration picker -
// used both by TrialUpgradeGate (Accounting/CSV-import's reactive popup)
// and TrialStatusBanner (the Owner Dashboard's proactive indicator), so the
// picker and submit logic exist in exactly one place. Also doubles as
// 6.8's renewal-request action for an already-paid tenant whose access
// lapsed - same shape, POST /admin/tenants/:id/upgrade-request either way.
// The months figure is deliberately just a starting signal for Dhanan's
// conversation, not a binding grant - 6.5's Super Admin calendar picker
// sets the real dates independently.
import { useState } from "react";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import Modal from "@/components/Modal";

const DURATION_OPTIONS: { months: number; label: string }[] = [
  { months: 6, label: "6 months" },
  { months: 12, label: "1 year" },
  { months: 24, label: "2 years" },
];

export default function UpgradeRequestModal({
  tenantId,
  title,
  pitch,
  onClose,
  // Section 6.8: the same request shape doubles as a renewal ask for an
  // already-paid tenant nearing expiry - "Request Renewal" reads better
  // there than "Request Upgrade". Defaults preserve the original wording
  // for every existing caller.
  submitLabel = "Request Upgrade",
  sendingLabel = "Sending...",
}: {
  tenantId: string;
  title: string;
  pitch: string;
  onClose: () => void;
  submitLabel?: string;
  sendingLabel?: string;
}) {
  const [months, setMonths] = useState<number>(12);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    setIsSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/admin/tenants/${tenantId}/upgrade-request`, {
        method: "POST",
        body: JSON.stringify({ months }),
      });
      setRequested(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not send your request. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose}>
      {requested ? (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <CheckCircle2 className="h-10 w-10 text-success" />
          <p className="text-sm font-medium text-dark-text">
            Thanks — we&apos;ll be in touch shortly.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-dark-text">{pitch}</p>

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">
              Roughly how long are you thinking?
            </span>
            <select
              value={months}
              onChange={(e) => setMonths(Number(e.target.value))}
              className="input"
            >
              {DURATION_OPTIONS.map((o) => (
                <option key={o.months} value={o.months}>
                  {o.label}
                </option>
              ))}
            </select>
            <span className="text-xs text-muted-text">
              Just a starting point for the conversation — the final access period is
              confirmed with you directly.
            </span>
          </label>

          {error && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button onClick={onClose} className="btn-secondary">
              Maybe later
            </button>
            <button
              onClick={handleSubmit}
              disabled={isSubmitting}
              className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? sendingLabel : submitLabel}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
