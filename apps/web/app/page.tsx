"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getSession, dashboardPathForRole } from "@/lib/auth";

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    const session = getSession();
    router.replace(session ? dashboardPathForRole(session.user.role) : "/login");
  }, [router]);

  return null;
}
