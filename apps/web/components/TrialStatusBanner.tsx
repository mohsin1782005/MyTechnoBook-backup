"use client";

// Section 6.4: proactive trial-status indicator on the Owner Dashboard -
// unlike TrialUpgradeGate (reactive, only seen if you click into a gated
// page), this is shown up front during the trial so the owner doesn't have
// to stumble onto Accounting/CSV-import to learn their trial is running out.
// Renders nothing outside a trial (isInTrial() false) or once access has
// already been granted (Section 6.5 clears trialEndsAt on grant, so the
// session's own field disappears on next login - see auth.ts's saveSession
// callers, which always persist the freshest /auth/login response).
import { useState } from "react";
import { Sparkles, Clock } from "lucide-react";
import UpgradeRequestModal from "@/components/UpgradeRequestModal";
import type { AuthUser } from "@/lib/auth";

export default function TrialStatusBanner({ user }: { user: AuthUser }) {
  const [isOpen, setIsOpen] = useState(false);

  if (!user.trialEndsAt || !user.tenantId) return null;

  const daysLeft = Math.ceil(
    (new Date(user.trialEndsAt).getTime() - new Date().getTime()) / (24 * 60 * 60 * 1000),
  );
  const pitch =
    "Full Access unlocks Accounting and CSV Import, and keeps your business running " +
    "beyond the 30-day trial. Let us know roughly how long you'd like, and we'll follow up " +
    "to confirm the details.";

  return (
    <>
      <div className="card flex shrink-0 flex-wrap items-center justify-between gap-4 border-l-4 border-l-teal p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal/10">
            {daysLeft > 0 ? (
              <Clock className="h-5 w-5 text-teal" />
            ) : (
              <Sparkles className="h-5 w-5 text-teal" />
            )}
          </div>
          <div>
            <p className="text-sm font-semibold text-navy">
              {daysLeft > 0
                ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left in your free trial`
                : "Your free trial has ended"}
            </p>
            <p className="text-sm text-muted-text">
              {user.upgradeRequestedAt
                ? `Upgrade requested on ${new Date(user.upgradeRequestedAt).toLocaleDateString()} — awaiting approval.`
                : "Request Full Access to unlock Accounting and CSV Import."}
            </p>
          </div>
        </div>
        {!user.upgradeRequestedAt && (
          <button onClick={() => setIsOpen(true)} className="btn-primary shrink-0">
            Request Upgrade
          </button>
        )}
      </div>

      {isOpen && (
        <UpgradeRequestModal
          tenantId={user.tenantId}
          title="Request Full Access"
          pitch={pitch}
          onClose={() => setIsOpen(false)}
        />
      )}
    </>
  );
}
