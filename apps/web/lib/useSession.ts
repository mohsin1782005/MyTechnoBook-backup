"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSession, type StoredSession } from "./auth";

export function useRequireSession(): StoredSession | null {
  const router = useRouter();
  const [session] = useState<StoredSession | null>(() => getSession());

  useEffect(() => {
    if (!session) {
      router.replace("/login");
    }
  }, [session, router]);

  return session;
}
