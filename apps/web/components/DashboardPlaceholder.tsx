"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LayoutDashboard, PackageSearch, LogOut } from "lucide-react";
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
    <div className="flex flex-1 items-center justify-center bg-light-grey px-4">
      <div className="card w-full max-w-sm p-8 text-center">
        <div className="mb-3 flex justify-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-navy">
            <LayoutDashboard className="h-6 w-6 text-white" />
          </div>
        </div>
        <h1 className="mb-1 text-xl font-semibold text-navy">{title}</h1>
        <p className="mb-6 text-sm text-muted-text">
          Signed in as <span className="font-medium text-dark-text">{user.name}</span>
          {" "}({user.role})
        </p>
        <div className="flex flex-col gap-2">
          <Link href="/products" className="btn-primary">
            <PackageSearch className="h-4 w-4" />
            Product Catalog
          </Link>
          <button onClick={handleLogout} className="btn-secondary">
            <LogOut className="h-4 w-4" />
            Log out
          </button>
        </div>
      </div>
    </div>
  );
}
