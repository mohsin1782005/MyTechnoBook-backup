// Section 13: dismissal tracking for GuidanceBanner. Same localStorage shape
// as lib/recentlyViewed.ts - client-only, per-browser/user rather than
// synced to the backend or scoped to a tenant. A new hire seeing a banner
// an existing admin already dismissed on their own device is the intended
// behavior here, not an oversight: the point is "have I personally seen
// this," not "has anyone at this business seen this."
const STORAGE_KEY = "yourpos_dismissed_guidance";

function getDismissedIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
  } catch {
    return new Set();
  }
}

export function isGuidanceDismissed(id: string): boolean {
  return getDismissedIds().has(id);
}

export function dismissGuidance(id: string) {
  if (typeof window === "undefined") return;
  const ids = getDismissedIds();
  ids.add(id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
}
