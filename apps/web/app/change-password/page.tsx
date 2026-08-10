"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, AlertCircle, CheckCircle2, Eye, EyeOff, LogOut, ShieldCheck } from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { clearSession, saveSession, dashboardPathForRole } from "@/lib/auth";

// Section 2.3: standalone page, deliberately not wrapped in DashboardLayout
// (no Sidebar/CommandPalette) - "nothing else is reachable" reads oddly if
// there's a nav full of links sitting right there, even though every other
// page would just bounce them straight back here anyway
// (useRequireSession()'s redirect). Same shell pattern as /login and
// /register, the app's other standalone auth screens.
export default function ChangePasswordPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!session) return null;

  function handleLogout() {
    clearSession();
    router.push("/login");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      // The backend has already cleared mustChangePassword server-side -
      // this mirrors that onto the stored session so useRequireSession()
      // stops redirecting here on the very next page it checks. Non-null
      // assertions below: this handler is only ever reachable from the
      // form's onSubmit, which doesn't render until the `if (!session)
      // return null` guard above has already passed - same pattern used
      // elsewhere in this codebase for the equivalent TS closure-narrowing
      // limitation (narrowing doesn't persist into a nested function).
      saveSession({
        ...session!,
        user: { ...session!.user, mustChangePassword: false },
      });

      setSuccess("Password updated. Taking you to your dashboard...");
      const destination = dashboardPathForRole(session!.user.role);
      setTimeout(() => {
        router.push(destination);
      }, 1200);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not update the password.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-1 items-center justify-center bg-light-grey px-4">
      <div className="card w-full max-w-sm p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-navy">
            <KeyRound className="h-6 w-6 text-white" />
          </div>
          <h1 className="text-2xl font-semibold text-navy">Set a new password</h1>
          <p className="mt-1 text-sm text-muted-text">
            For security, you need to change your temporary password before you can
            continue.
          </p>
        </div>

        <div className="mb-4 flex items-start gap-2 rounded-lg border border-teal/30 bg-teal/5 p-3">
          <ShieldCheck className="h-4 w-4 shrink-0 text-teal" />
          <p className="text-xs text-dark-text">
            Signed in as <span className="font-medium">{session.user.name}</span>. Enter the
            temporary password you were given, then choose a new one.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Temporary password</span>
            <input
              type={showPasswords ? "text" : "password"}
              autoComplete="current-password"
              autoFocus
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="input"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">New password</span>
            <input
              type={showPasswords ? "text" : "password"}
              autoComplete="new-password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="input"
            />
            <span className="text-xs text-muted-text">At least 8 characters, with a letter and a number.</span>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Confirm new password</span>
            <input
              type={showPasswords ? "text" : "password"}
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="input"
            />
          </label>

          <button
            type="button"
            onClick={() => setShowPasswords((v) => !v)}
            className="flex items-center gap-1.5 self-start text-xs text-muted-text transition-colors duration-150 hover:text-teal"
          >
            {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showPasswords ? "Hide" : "Show"} passwords
          </button>

          {error && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}
          {success && (
            <p className="banner-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {success}
            </p>
          )}

          <button type="submit" disabled={isSubmitting} className="btn-primary mt-2">
            {isSubmitting ? "Updating..." : "Update password & continue"}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center justify-center gap-1.5 self-center text-sm text-muted-text transition-colors duration-150 hover:text-error"
          >
            <LogOut className="h-3.5 w-3.5" />
            Log out instead
          </button>
        </form>
      </div>
    </div>
  );
}
