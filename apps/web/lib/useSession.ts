"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSession, type StoredSession } from "./auth";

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

  return state.status === "authenticated" ? state.session : null;
}
