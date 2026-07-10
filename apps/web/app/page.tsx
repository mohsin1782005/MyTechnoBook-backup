"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LoadingSpinner } from "@/components/shared/LoadingSpinner";

export default function RootPage() {
  const router = useRouter();

  useEffect(() => {
    // Redirect to the login page on initial load
    router.replace("/login");
  }, [router]);

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 bg-light-grey min-h-screen">
      <div className="text-center space-y-4">
        <LoadingSpinner size="lg" />
        <p className="text-sm font-semibold text-muted-text animate-pulse">
          Redirecting to YourPOS portal...
        </p>
      </div>
    </div>
  );
}
