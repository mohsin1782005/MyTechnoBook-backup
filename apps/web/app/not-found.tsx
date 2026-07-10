"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { Home } from "lucide-react";

export default function NotFound() {
  const router = useRouter();

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 bg-light-grey min-h-screen text-center select-none">
      <div className="space-y-6 max-w-md">
        
        {/* Error Code */}
        <h1 className="text-9xl font-extrabold text-teal-accent/15 tracking-widest">
          404
        </h1>

        {/* Message and Description */}
        <div className="space-y-2">
          <h2 className="text-2xl font-extrabold text-navy">Page Not Found</h2>
          <p className="text-sm text-muted-text leading-relaxed">
            The page you are looking for does not exist or you do not have permission to view it.
          </p>
        </div>

        {/* Action Button */}
        <div className="pt-4">
          <button
            onClick={() => router.push("/login")}
            className="inline-flex items-center space-x-2 py-3 px-6 bg-teal-accent hover:bg-teal-accent/90 text-white font-bold text-sm rounded-lg shadow-md transition-colors cursor-pointer"
          >
            <Home className="h-4 w-4" />
            <span>Go to Portal login</span>
          </button>
        </div>

      </div>
    </div>
  );
}
