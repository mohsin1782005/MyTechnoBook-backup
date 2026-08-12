"use client";

import { useEffect, useState } from "react";
import { Lightbulb, X } from "lucide-react";
import { isGuidanceDismissed, dismissGuidance } from "@/lib/guidance";

/**
 * Section 13: proactive, dismissible first-visit guidance for a screen or
 * tab - the "guiding notification" the roadmap asked for, scoped in the
 * 13.1 design pass as inline banners rather than a floating toast (see
 * Toast.tsx, reserved for its existing one-off transient-notice use case)
 * or a persistent help panel (scoped out - this is the proactive-nudge
 * half, not an on-demand reference). Visually mirrors TrialStatusBanner's
 * Banner shape (card, border-l-4, icon circle, headline + body) so it reads
 * as the same family of "this page wants your attention" component, not a
 * new pattern.
 *
 * Shown once per browser/user per `id`; dismissing hides it forever on that
 * device (lib/guidance.ts). Each call site picks its own stable id, e.g.
 * "accounting.chart-of-accounts.intro" - there's no rules engine or
 * state-based trigger in this first pass, just "have I dismissed this
 * before."
 */
export default function GuidanceBanner({
  id,
  headline,
  children,
}: {
  id: string;
  headline: string;
  children: React.ReactNode;
}) {
  // Starts `null` (renders nothing) so server and first client render match -
  // localStorage isn't available during SSR, same hydration-safety reasoning
  // as lib/useSession.ts. The real check happens once, client-only, below.
  const [isVisible, setIsVisible] = useState<boolean | null>(null);

  useEffect(() => {
    // Same synchronous-localStorage-read exception as lib/useSession.ts -
    // there's no natural await to put this after, and the read itself is
    // instant; it's the "read a client-only external system once on mount"
    // case the lint rule intends to allow.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsVisible(!isGuidanceDismissed(id));
  }, [id]);

  if (!isVisible) return null;

  return (
    <div className="card flex shrink-0 items-start gap-3 border-l-4 border-l-teal p-4">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal/10">
        <Lightbulb className="h-5 w-5 text-teal" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-navy">{headline}</p>
        <div className="mt-1 text-sm text-muted-text">{children}</div>
      </div>
      <button
        onClick={() => {
          dismissGuidance(id);
          setIsVisible(false);
        }}
        aria-label="Dismiss"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-text transition-colors duration-150 hover:bg-light-grey hover:text-navy"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
