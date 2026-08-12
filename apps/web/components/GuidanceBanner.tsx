"use client";

import { useEffect, useState } from "react";
import { Lightbulb, X, ChevronRight } from "lucide-react";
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
 * First visit (never dismissed) renders the full banner. Once dismissed, it
 * collapses in place to a slim one-line strip (icon + headline) instead of
 * disappearing entirely - clicking that strip re-expands the full content
 * for as long as you're on the page. That's a local, temporary peek only:
 * it does not clear the dismissed record in lib/guidance.ts, so the next
 * visit starts collapsed again. This is deliberate - "let me double-check
 * what this meant" shouldn't re-enroll the banner in auto-showing on every
 * future visit, which is what a full reset would do. dismissGuidance() is
 * idempotent, so re-collapsing an already-dismissed banner is harmless.
 *
 * Entirely self-contained: nothing above this component needs to change to
 * pick up restore behavior - every call site (all seven shipped banners
 * plus Bank Reconciliation) gets it automatically.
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
  // `null` until resolved (renders nothing) so server and first client
  // render match - localStorage isn't available during SSR, same
  // hydration-safety reasoning as lib/useSession.ts. Once resolved, this
  // doubles as the expand/collapse toggle: true = full banner, false =
  // collapsed strip.
  const [expanded, setExpanded] = useState<boolean | null>(null);

  useEffect(() => {
    // Same synchronous-localStorage-read exception as lib/useSession.ts -
    // there's no natural await to put this after, and the read itself is
    // instant; it's the "read a client-only external system once on mount"
    // case the lint rule intends to allow.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setExpanded(!isGuidanceDismissed(id));
  }, [id]);

  if (expanded === null) return null;

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className="flex shrink-0 items-center gap-2 rounded-md border-l-4 border-l-teal bg-white px-4 py-2 text-left shadow-sm transition-colors duration-150 hover:bg-light-grey"
      >
        <Lightbulb className="h-4 w-4 shrink-0 text-teal" />
        <span className="min-w-0 flex-1 truncate text-sm text-muted-text">{headline}</span>
        <span className="flex shrink-0 items-center gap-0.5 text-xs font-medium text-teal">
          Show tip
          <ChevronRight className="h-3.5 w-3.5" />
        </span>
      </button>
    );
  }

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
          setExpanded(false);
        }}
        aria-label="Dismiss"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-text transition-colors duration-150 hover:bg-light-grey hover:text-navy"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
