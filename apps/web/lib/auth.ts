export type UserRole = "SUPER_ADMIN" | "ADMIN" | "MANAGER" | "CASHIER";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  tenantId: string;
  tenantStatus?: string;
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

export function dashboardPathForRole(role: UserRole): string {
  switch (role) {
    case "SUPER_ADMIN":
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
