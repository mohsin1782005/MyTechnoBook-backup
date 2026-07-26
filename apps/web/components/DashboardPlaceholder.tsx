"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { clearSession } from "@/lib/auth";
import { useRequireSession } from "@/lib/useSession";

export default function DashboardPlaceholder({ title }: { title: string }) {
  const router = useRouter();
  const session = useRequireSession();

  function handleLogout() {
    clearSession();
    router.push("/login");
  }

  if (!session) return null;
  const { user } = session;

  return (
    <div className="flex flex-1 items-center justify-center bg-zinc-50 px-4">
      <div className="w-full max-w-sm rounded-xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
        <h1 className="mb-1 text-xl font-semibold text-zinc-900">{title}</h1>
        <p className="mb-6 text-sm text-zinc-500">
          Signed in as <span className="font-medium text-zinc-700">{user.name}</span>
          {" "}({user.role})
        </p>
        <div className="flex flex-col gap-2">
          <Link
            href="/products"
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-800"
          >
            Product Catalog
          </Link>
          <button
            onClick={handleLogout}
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100"
          >
            Log out
          </button>
        </div>
      </div>
    </div>
  );
}
