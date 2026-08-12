"use client";

// Section 6.1: shown instead of the real feature on Accounting and CSV
// Import when the current tenant is on the self-service trial (see
// lib/trial.ts). A soft upsell, not a silent block - the nav link stays
// live and clickable, this is what it leads to instead of the real screen.
// "Request Upgrade" is a minimal placeholder (Tenant.upgradeRequestedAt),
// not the full subscription-timeline/approval flow - that's 6.4/6.5's job
// once scoped.
import { useState } from "react";
import { Sparkles, CheckCircle2, AlertCircle } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import Modal from "@/components/Modal";

export default function TrialUpgradeGate({
  tenantId,
  featureName,
  pitch,
}: {
  tenantId: string;
  featureName: string;
  pitch: string;
}) {
  const [isOpen, setIsOpen] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRequestUpgrade() {
    setIsSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/admin/tenants/${tenantId}/upgrade-request`, { method: "POST" });
      setRequested(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not send your request. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      {/* The real feature never mounts during a trial - this is what's here instead. */}
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-24">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-teal/10">
          <Sparkles className="h-7 w-7 text-teal" />
        </div>
        <h1 className="text-xl font-semibold text-navy">{featureName} is part of Full Access</h1>
        <p className="max-w-sm text-center text-sm text-muted-text">{pitch}</p>
        {!isOpen && (
          <button onClick={() => setIsOpen(true)} className="btn-primary mt-2">
            Learn more
          </button>
        )}
      </div>

      {isOpen && (
        <Modal title={`Unlock ${featureName}`} onClose={() => setIsOpen(false)}>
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

              {error && (
                <p className="banner-error">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button onClick={() => setIsOpen(false)} className="btn-secondary">
                  Maybe later
                </button>
                <button
                  onClick={handleRequestUpgrade}
                  disabled={isSubmitting}
                  className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSubmitting ? "Sending..." : "Request Upgrade"}
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
