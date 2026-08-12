"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getSession, dashboardPathForRole } from "@/lib/auth";

/**
 * Section 11: mounted invisibly at the top of the landing page. If a valid
 * session already exists, redirects straight to that user's dashboard -
 * same pattern most SaaS products use, so a returning logged-in user
 * landing on "/" doesn't have to click through marketing copy to reach
 * their own dashboard.
 *
 * Client-only (localStorage-backed, see lib/auth.ts), so there's a brief
 * flash of landing content before this fires for an already-logged-in
 * visitor - an accepted trade-off. The alternative is making the whole
 * landing page a client component blocked behind this same check, which
 * would mean a blank/loading frame for every new, logged-out visitor -
 * the wrong default for a marketing page whose primary audience isn't
 * logged in yet.
 */
export default function SessionRedirect() {
  const router = useRouter();

  useEffect(() => {
    const session = getSession();
    if (session) {
      router.replace(dashboardPathForRole(session.user.role));
    }
  }, [router]);

  return null;
}
