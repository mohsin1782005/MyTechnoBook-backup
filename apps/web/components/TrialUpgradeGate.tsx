"use client";

// Section 6.1: shown instead of the real feature on Accounting and CSV
// Import when the current tenant is on the self-service trial (see
// lib/trial.ts). A soft upsell, not a silent block - the nav link stays
// live and clickable, this is what it leads to instead of the real screen.
// Section 6.4: the modal itself (duration picker + submit) now lives in the
// shared UpgradeRequestModal, also used by TrialStatusBanner on the Owner
// Dashboard - this component just supplies the full-page placeholder and
// the "Learn more" trigger around it.
import { useState } from "react";
import { Sparkles } from "lucide-react";
import UpgradeRequestModal from "@/components/UpgradeRequestModal";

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
        <UpgradeRequestModal
          tenantId={tenantId}
          title={`Unlock ${featureName}`}
          pitch={pitch}
          onClose={() => setIsOpen(false)}
        />
      )}
    </>
  );
}
