"use client";

// Section 6.4: proactive trial-status indicator on the Owner Dashboard -
// unlike TrialUpgradeGate (reactive, only seen if you click into a gated
// page), this is shown up front during the trial so the owner doesn't have
// to stumble onto Accounting/CSV-import to learn their trial is running out.
// Renders nothing outside a trial (isInTrial() false) or once access has
// already been granted (Section 6.5 clears trialEndsAt on grant, so the
// session's own field disappears on next login - see auth.ts's saveSession
// callers, which always persist the freshest /auth/login response).
//
// Section 6.7/6.8: this component now also covers the OTHER half of the
// tenant lifecycle - a paid tenant (subscriptionEnd set, trialEndsAt null)
// within 30 days of its access ending sees the same shape of banner, with
// "Request Renewal" instead of "Request Upgrade". A tenant is only ever on
// one track at a time (grantAccess() always clears one field when it sets
// the other), so exactly one of the two branches below can ever render.
// Once a tenant's access actually lapses (past subscriptionEnd), it's
// flipped to PENDING at login time (see auth.service.ts) and blocked from
// signing in at all - so there's no "expired" state to show here, only
// "expiring soon".
import { useState } from "react";
import { Sparkles, Clock } from "lucide-react";
import UpgradeRequestModal from "@/components/UpgradeRequestModal";
import { daysUntil, isExpiringSoon } from "@/lib/expiry";
import type { AuthUser } from "@/lib/auth";

export default function TrialStatusBanner({ user }: { user: AuthUser }) {
  const [isOpen, setIsOpen] = useState(false);

  if (!user.tenantId) return null;

  if (user.trialEndsAt) {
    const daysLeft = daysUntil(user.trialEndsAt);
    const pitch =
      "Full Access unlocks Accounting and CSV Import, and keeps your business running " +
      "beyond the 30-day trial. Let us know roughly how long you'd like, and we'll follow up " +
      "to confirm the details.";

    return (
      <>
        <Banner
          icon={daysLeft > 0 ? <Clock className="h-5 w-5 text-teal" /> : <Sparkles className="h-5 w-5 text-teal" />}
          headline={
            daysLeft > 0
              ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left in your free trial`
              : "Your free trial has ended"
          }
          subtext={
            user.upgradeRequestedAt
              ? `Upgrade requested on ${new Date(user.upgradeRequestedAt).toLocaleDateString()} — awaiting approval.`
              : "Request Full Access to unlock Accounting and CSV Import."
          }
          showAction={!user.upgradeRequestedAt}
          actionLabel="Request Upgrade"
          onAction={() => setIsOpen(true)}
        />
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

  if (user.subscriptionEnd && isExpiringSoon(user.subscriptionEnd)) {
    const daysLeft = daysUntil(user.subscriptionEnd);
    const pitch =
      "Renewing keeps your business running without interruption. Let us know roughly how " +
      "long you'd like to extend, and we'll follow up to confirm the details.";

    return (
      <>
        <Banner
          icon={<Clock className="h-5 w-5 text-warning" />}
          iconBg="bg-warning-bg"
          borderColor="border-l-warning"
          headline={`Your subscription expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`}
          subtext={
            user.upgradeRequestedAt
              ? `Renewal requested on ${new Date(user.upgradeRequestedAt).toLocaleDateString()} — awaiting approval.`
              : `Access ends ${new Date(user.subscriptionEnd).toLocaleDateString()}.`
          }
          showAction={!user.upgradeRequestedAt}
          actionLabel="Request Renewal"
          onAction={() => setIsOpen(true)}
        />
        {isOpen && (
          <UpgradeRequestModal
            tenantId={user.tenantId}
            title="Request Renewal"
            pitch={pitch}
            submitLabel="Request Renewal"
            onClose={() => setIsOpen(false)}
          />
        )}
      </>
    );
  }

  return null;
}

function Banner({
  icon,
  iconBg = "bg-teal/10",
  borderColor = "border-l-teal",
  headline,
  subtext,
  showAction,
  actionLabel,
  onAction,
}: {
  icon: React.ReactNode;
  iconBg?: string;
  borderColor?: string;
  headline: string;
  subtext: string;
  showAction: boolean;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div
      className={`card flex shrink-0 flex-wrap items-center justify-between gap-4 border-l-4 p-4 ${borderColor}`}
    >
      <div className="flex items-center gap-3">
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${iconBg}`}>
          {icon}
        </div>
        <div>
          <p className="text-sm font-semibold text-navy">{headline}</p>
          <p className="text-sm text-muted-text">{subtext}</p>
        </div>
      </div>
      {showAction && (
        <button onClick={onAction} className="btn-primary shrink-0">
          {actionLabel}
        </button>
      )}
    </div>
  );
}
