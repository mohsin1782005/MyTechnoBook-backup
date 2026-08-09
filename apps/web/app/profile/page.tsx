"use client";

import { useEffect, useState } from "react";
import { User, AlertCircle, CheckCircle2, KeyRound, Eye, EyeOff } from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { roleLabel } from "@/lib/auth";
import type { Branch } from "@/lib/types";
import DashboardLayout from "@/components/DashboardLayout";

// UI-MED-09: view-only profile (name/email/role/branch come straight from the
// stored session - no new read endpoint needed) plus self-service password
// change, the one actual mutation this screen needs.
export default function ProfilePage() {
  const session = useRequireSession();

  const [branchName, setBranchName] = useState<string | null>(null);
  useEffect(() => {
    if (!session?.user.branchId) return;
    (async () => {
      try {
        const branches = await apiFetch<Branch[]>("/branches");
        setBranchName(branches.find((b) => b.id === session.user.branchId)?.name ?? null);
      } catch {
        // Non-fatal - the branch name just won't show.
      }
    })();
  }, [session]);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!session) return null;

  async function handleChangePassword(e: React.FormEvent) {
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
      setSuccess("Password updated.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not update the password.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <DashboardLayout session={session}>
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-6 px-4 py-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <User className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Your Profile</h1>
            <p className="text-sm text-muted-text">Account details and password</p>
          </div>
        </div>

        <div className="card flex flex-col gap-3 p-5">
          <DetailRow label="Name" value={session.user.name} />
          <DetailRow label="Email" value={session.user.email} />
          <DetailRow label="Role" value={roleLabel(session.user.role)} />
          {session.user.branchId && <DetailRow label="Branch" value={branchName ?? "—"} />}
        </div>

        <form onSubmit={handleChangePassword} className="card flex flex-col gap-4 p-5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-teal" />
            <h2 className="text-sm font-semibold text-navy">Change password</h2>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Current password</span>
            <input
              type={showPasswords ? "text" : "password"}
              autoComplete="current-password"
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

          <button type="submit" disabled={isSubmitting} className="btn-primary self-start">
            {isSubmitting ? "Updating..." : "Update password"}
          </button>
        </form>
      </div>
    </DashboardLayout>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between border-b border-zinc-50 pb-2 last:border-0 last:pb-0">
      <span className="text-sm text-muted-text">{label}</span>
      <span className="text-sm font-medium text-dark-text">{value}</span>
    </div>
  );
}
