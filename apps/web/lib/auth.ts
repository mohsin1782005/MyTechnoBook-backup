export type UserRole = "SUPER_ADMIN" | "ADMIN" | "MANAGER" | "CASHIER";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  /** null for SUPER_ADMIN, who belongs to the platform rather than any one business. */
  tenantId: string | null;
  tenantStatus?: string;
  /** The staff member's assigned branch, if any. Optional because sessions stored
   *  before branch assignment existed won't have it - callers must handle undefined. */
  branchId?: string | null;
  /** ISO 4217 code, e.g. "USD"/"ZAR"/"GBP". Null for SUPER_ADMIN (no tenant of their
   *  own). Optional because sessions stored before this feature existed won't have it -
   *  lib/currency.ts falls back to USD when missing. */
  currency?: string | null;
  /** Per-tenant on/off switches for optional modules. Null for SUPER_ADMIN. Optional
   *  because sessions stored before this feature existed won't have it - lib/features.ts
   *  treats a missing key (or a missing object) as enabled, matching the backend's
   *  "absent key = on" default. */
  enabledFeatures?: Record<string, boolean> | null;
  /** Section 6.1: ISO timestamp, set only for a tenant that signed up via the
   *  self-service 30-day-trial path (null for "Request full access" and for
   *  SUPER_ADMIN, and for any session predating this feature). Drives the
   *  Accounting/CSV-import upgrade-prompt gate - see lib/trial.ts. */
  trialEndsAt?: string | null;
  /** Section 6.4: ISO timestamp of the most recent "Request Upgrade"/renewal
   *  request, null once 6.5's Super Admin grant fulfils it (or none has ever
   *  been made). Optional because sessions predating this feature won't
   *  have it. */
  upgradeRequestedAt?: string | null;
  /** Section 6.7: ISO timestamp, non-null only once a real access period has
   *  been granted (Section 6.5). Drives the Owner Dashboard's paid-
   *  subscription countdown/renewal banner - mutually exclusive with
   *  trialEndsAt above (grantAccess() always clears one when it sets the
   *  other). Optional because sessions predating this feature won't have it. */
  subscriptionEnd?: string | null;
  /** Section 2.3: true only for accounts created via the manual-credential
   *  (generated Staff ID) path - useRequireSession() redirects to
   *  /change-password whenever this is true, on every protected page.
   *  Optional because sessions stored before this feature existed won't
   *  have it - treated as falsy (no forced redirect) when missing. */
  mustChangePassword?: boolean;
}

export interface StoredSession {
  accessToken: string;
  user: AuthUser;
}

const STORAGE_KEY = "yourpos_session";

export function saveSession(session: StoredSession) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

export function getSession(): StoredSession | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredSession;
  } catch {
    return null;
  }
}

export function clearSession() {
  localStorage.removeItem(STORAGE_KEY);
}

// UI-LOW-03: human-readable labels instead of the raw enum value wherever a
// role is shown to a user (sidebar, dashboard headers, staff table).
const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: "Platform Admin",
  ADMIN: "Admin",
  MANAGER: "Manager",
  CASHIER: "Cashier",
};

export function roleLabel(role: UserRole): string {
  return ROLE_LABELS[role] ?? role;
}

export function dashboardPathForRole(role: UserRole): string {
  switch (role) {
    // SUPER_ADMIN has no tenantId, so /admin (the business owner dashboard, which
    // queries tenant-scoped data) would render empty for them. They get the platform
    // view instead.
    case "SUPER_ADMIN":
      return "/super-admin";
    case "ADMIN":
      return "/admin";
    case "MANAGER":
      return "/manager";
    case "CASHIER":
      return "/pos";
    default:
      return "/login";
  }
}
