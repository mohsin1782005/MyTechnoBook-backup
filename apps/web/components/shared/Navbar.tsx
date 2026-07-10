"use client";

import React from "react";
import { LogOut, User, Store } from "lucide-react";
import { useRouter } from "next/navigation";

interface NavbarProps {
  businessName?: string;
  userName?: string;
  role?: "Cashier" | "Manager" | "Admin" | "Super-Admin";
  branchName?: string;
}

export function Navbar({
  businessName = "YourPOS",
  userName = "Mohsin",
  role = "Cashier",
  branchName = "Downtown Main Branch",
}: NavbarProps) {
  const router = useRouter();

  const handleLogout = () => {
    // Clear session details if any and redirect to login page
    router.push("/login");
  };

  const isSuperAdmin = role === "Super-Admin";

  return (
    <nav className="fixed top-0 left-0 right-0 h-16 bg-navy text-white z-40 px-6 flex items-center justify-between border-b border-teal-accent/20 select-none shadow-md">
      {/* Left: Business Logo / Title */}
      <div className="flex items-center space-x-3">
        <Store className="h-6 w-6 text-teal-accent" />
        <span className="text-xl font-bold tracking-wider text-white">
          {isSuperAdmin ? "YourPOS Admin" : businessName}
        </span>
        {isSuperAdmin && (
          <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-error-red-bg text-error-red">
            SUPER ADMIN
          </span>
        )}
      </div>

      {/* Center: Branch Indicator (Not shown for Super Admin / Admin) */}
      {!isSuperAdmin && role !== "Admin" && branchName && (
        <div className="hidden md:flex items-center space-x-2 bg-navy-light px-4 py-1.5 rounded-lg border border-teal-accent/10">
          <Store className="h-4 w-4 text-teal-accent" />
          <span className="text-sm font-medium tracking-wide text-gray-200">
            {branchName}
          </span>
        </div>
      )}

      {/* Right: Cashier / Profile Details & Logout */}
      <div className="flex items-center space-x-4">
        <div className="flex items-center space-x-3 text-right">
          <div className="hidden sm:block">
            <div className="text-sm font-semibold tracking-wide text-white">{userName}</div>
            <div className="text-xs text-teal-accent font-medium">{role}</div>
          </div>
          <div className="h-9 w-9 rounded-full bg-teal-accent/20 border border-teal-accent/30 flex items-center justify-center text-teal-accent font-bold">
            <User className="h-4 w-4" />
          </div>
        </div>

        <div className="h-6 w-px bg-white/10" />

        <button
          onClick={handleLogout}
          className="flex items-center justify-center p-2 rounded-lg hover:bg-error-red-bg hover:text-error-red transition-all duration-200 group"
          title="Sign Out"
        >
          <LogOut className="h-5 w-5 text-gray-300 group-hover:text-error-red transition-colors" />
        </button>
      </div>
    </nav>
  );
}
