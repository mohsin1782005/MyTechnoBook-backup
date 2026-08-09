// UI-MED-01 / UI-HIGH-06: shared between the "Recent" panel and the Ctrl+K
// command palette's own recent-records section. localStorage-backed,
// client-only - a session-local convenience, not synced data.
const STORAGE_KEY = "yourpos_recently_viewed";
const MAX_ENTRIES = 5;

export type RecentEntryType = "product" | "customer" | "supplier";

export interface RecentEntry {
  type: RecentEntryType;
  id: string;
  label: string;
  href: string;
  viewedAt: number;
}

export function getRecentlyViewed(): RecentEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as RecentEntry[]) : [];
  } catch {
    return [];
  }
}

export function recordRecentlyViewed(entry: Omit<RecentEntry, "viewedAt">) {
  if (typeof window === "undefined") return;
  const existing = getRecentlyViewed().filter((e) => !(e.type === entry.type && e.id === entry.id));
  const next = [{ ...entry, viewedAt: Date.now() }, ...existing].slice(0, MAX_ENTRIES);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}
