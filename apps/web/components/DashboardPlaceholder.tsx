"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSession, clearSession, type AuthUser } from "@/lib/auth";

export default function DashboardPlaceholder({ title }: { title: string }) {
  const router = useRouter();
  const [user] = useState<AuthUser | null>(() => getSession()?.user ?? null);

  useEffect(() => {
    if (!user) {
      router.replace("/login");
    }
  }, [user, router]);

  function handleLogout() {
    clearSession();
    router.push("/login");
  }

  if (!user) return null;

  return (
    <div className="flex flex-1 items-center justify-center bg-zinc-50 px-4">
      <div className="w-full max-w-sm rounded-xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
        <h1 className="mb-1 text-xl font-semibold text-zinc-900">{title}</h1>
        <p className="mb-6 text-sm text-zinc-500">
          Signed in as <span className="font-medium text-zinc-700">{user.name}</span>
          {" "}({user.role})
        </p>
        <button
          onClick={handleLogout}
          className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100"
        >
          Log out
        </button>
      </div>
    </div>
  );
}
