"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mail, Lock, AlertCircle, Loader2, Store, Eye, EyeOff } from "lucide-react";
import { saveSession, dashboardPathForRole, type AuthUser } from "@/lib/auth";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

interface LoginResponse {
  accessToken: string;
  user: AuthUser;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data?.message || "Invalid email or password");
        return;
      }

      const { accessToken, user } = data as LoginResponse;

      // The API issues a token even when the tenant isn't ACTIVE, but every protected
      // endpoint then 403s. Stop here rather than dropping them on a dashboard where
      // nothing loads - now reachable in practice via the public registration form.
      if (user.tenantStatus === "PENDING") {
        setError(
          "Your business is still awaiting approval. You'll be emailed once it's active.",
        );
        return;
      }
      if (user.tenantStatus === "SUSPENDED") {
        setError("This business account has been suspended. Please contact support.");
        return;
      }

      saveSession({ accessToken, user });
      // Section 2.3: staff added via the manual-credential (generated
      // Staff ID) path must change their temp password before anything
      // else is reachable - useRequireSession() enforces this on every
      // other page too (direct navigation, refresh), this is just the
      // first, immediate redirect right after login.
      router.push(user.mustChangePassword ? "/change-password" : dashboardPathForRole(user.role));
    } catch {
      // MED-02: the dev-mode "is the API running on port 3000?" hint leaked
      // infra detail in production. Keep it for local debugging only.
      setError(
        process.env.NODE_ENV === "production"
          ? "Service unavailable, please try again."
          : "Could not reach the server. Is the API running on port 3000?",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-1 items-center justify-center bg-light-grey px-4">
      <div className="card w-full max-w-sm p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-navy">
            <Store className="h-6 w-6 text-white" />
          </div>
          <h1 className="text-2xl font-semibold text-navy">YourPOS</h1>
          <p className="mt-1 text-sm text-muted-text">Sign in to your account</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="email" className="text-sm font-medium text-dark-text">
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input w-full pl-9"
                placeholder="you@business.com"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="password" className="text-sm font-medium text-dark-text">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input w-full pl-9 pr-10"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-text transition-colors duration-150 hover:text-dark-text"
                aria-label={showPassword ? "Hide password" : "Show password"}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}

          <button type="submit" disabled={isSubmitting} className="btn-primary mt-2">
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {isSubmitting ? "Signing in..." : "Sign in"}
          </button>

          <p className="text-center text-sm text-muted-text">
            New business?{" "}
            <Link
              href="/register"
              className="font-medium text-teal transition-colors duration-150 hover:text-teal-dark"
            >
              Register here
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
