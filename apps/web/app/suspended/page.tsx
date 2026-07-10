"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { Ban, LogOut } from "lucide-react";

export default function SuspendedPage() {
  const router = useRouter();

  const handleLogout = () => {
    router.push("/login");
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 bg-white min-h-screen">
      <div className="max-w-md w-full text-center space-y-8">
        
        {/* Lock/Ban Icon */}
        <div className="inline-flex p-6 rounded-full bg-error-red-bg text-error-red border border-error-red/10">
          <Ban className="h-16 w-16" />
        </div>

        {/* Headings */}
        <div className="space-y-3">
          <h1 className="text-3xl font-extrabold tracking-tight text-error-red">
            Your Account Has Been Suspended
          </h1>
          <p className="text-sm text-muted-text max-w-sm mx-auto leading-relaxed">
            Access to your account has been suspended. Please contact support to resolve this issue.
          </p>
        </div>

        {/* Contact info and actions */}
        <div className="pt-6 border-t border-light-grey space-y-6">
          <div className="text-xs text-muted-text">
            Contact Support: <span className="font-semibold text-dark-text">support@yourpos.com</span>
          </div>

          <button
            onClick={handleLogout}
            className="inline-flex items-center space-x-2 px-6 py-2.5 bg-light-grey hover:bg-gray-200 text-dark-text font-bold text-sm rounded-lg transition-colors border border-gray-200"
          >
            <LogOut className="h-4 w-4" />
            <span>Log Out</span>
          </button>
        </div>

      </div>
    </div>
  );
}
