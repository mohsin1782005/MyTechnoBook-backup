"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { clearSession, getSession, type StoredSession } from "./auth";

// LOW-03: idle session timeout, role-aware - a cashier's till is more likely
// to sit unattended at a public counter than an admin's own desk.
const IDLE_TIMEOUT_MS = {
  CASHIER: 30 * 60 * 1000,
  DEFAULT: 60 * 60 * 1000,
} as const;
const ACTIVITY_EVENTS = ["mousemove", "keydown", "mousedown", "touchstart", "scroll"] as const;

type SessionState =
  | { status: "loading" }
  | { status: "authenticated"; session: StoredSession }
  | { status: "unauthenticated" };

/**
 * Reads the client-only session (localStorage) without causing a hydration
 * mismatch. `getSession()` returns different results on the server (always
 * null) vs. the client (real value), so it must never be read during the
 * render that has to match server output. State starts at an identical
 * "loading" value on both server and client; the real check happens exactly
 * once, in an effect, which only ever runs client-side.
 */
export function useRequireSession(): StoredSession | null {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<SessionState>({ status: "loading" });

  // Deliberate exception: this reads a client-only external system
  // (localStorage) exactly once after mount, which is the textbook use case
  // for an effect. It can't be moved out of an effect without reintroducing
  // the hydration mismatch this hook exists to avoid.
  useEffect(() => {
    const session = getSession();
    if (session) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState({ status: "authenticated", session });
    } else {
      setState({ status: "unauthenticated" });
      router.replace("/login");
    }
  }, [router]);

  // LOW-03: applies everywhere this hook is used - every authenticated
  // screen in the app, POS included, since this is the one hook they all
  // already call. A plain timeout (not re-derived from a stored timestamp)
  // is enough here: it only needs to survive activity on the current tab,
  // not a page reload - closing/reopening the tab re-running this effect
  // and getting a fresh timeout is an acceptable, safe default (errs toward
  // staying logged in across a reload, not toward a surprise logout).
  const role = state.status === "authenticated" ? state.session.user.role : null;
  useEffect(() => {
    if (!role) return;
    const timeoutMs = role === "CASHIER" ? IDLE_TIMEOUT_MS.CASHIER : IDLE_TIMEOUT_MS.DEFAULT;
    let timer: ReturnType<typeof setTimeout>;

    function handleIdleTimeout() {
      clearSession();
      router.replace("/login");
    }

    function resetTimer() {
      clearTimeout(timer);
      timer = setTimeout(handleIdleTimeout, timeoutMs);
    }

    resetTimer();
    ACTIVITY_EVENTS.forEach((event) => window.addEventListener(event, resetTimer, { passive: true }));
    return () => {
      clearTimeout(timer);
      ACTIVITY_EVENTS.forEach((event) => window.removeEventListener(event, resetTimer));
    };
  }, [role, router]);

  // Section 2.3: every protected page calls this hook, so this is the one
  // place that guarantees "nothing else is reachable until they set a new
  // one" holds even on a direct URL/refresh, not just right after login
  // (see app/login/page.tsx for that first redirect). The backend's
  // MustChangePasswordGuard enforces the same thing server-side - this is
  // the UX-level mirror of it, not the actual security boundary.
  const mustChangePassword =
    state.status === "authenticated" ? state.session.user.mustChangePassword : false;
  useEffect(() => {
    if (!mustChangePassword || pathname === "/change-password") return;
    router.replace("/change-password");
  }, [mustChangePassword, pathname, router]);

  return state.status === "authenticated" ? state.session : null;
}
