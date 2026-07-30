"use client";

import { useState } from "react";
import { Plus, AlertCircle, Loader2 } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import Modal from "@/components/Modal";

// Shared by the Owner Dashboard's "Branches & Tills" tab. Branch/till setup belongs to
// the business itself, so these live here rather than on the platform-admin screens.

export function CreateBranchModal({
  tenantId,
  onClose,
  onCreated,
}: {
  tenantId: string;
  onClose: () => void;
  onCreated: (message: string) => void;
}) {
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Branch name is required.");
      return;
    }

    setIsSaving(true);
    try {
      await apiFetch(`/admin/tenants/${tenantId}/branches`, {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), location: location.trim() || undefined }),
      });
      onCreated(`Branch "${name.trim()}" created.`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create this branch.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Modal title="Add branch" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-dark-text">Branch name</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input"
            placeholder="Main Branch Bulawayo"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-dark-text">Location</span>
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="input"
            placeholder="Bulawayo City Centre (optional)"
          />
        </label>

        {error && (
          <p className="banner-error">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={isSaving} className="btn-primary">
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Creating...
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                Create branch
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function CreateTillModal({
  tenantId,
  branch,
  onClose,
  onCreated,
}: {
  tenantId: string;
  branch: { id: string; name: string };
  onClose: () => void;
  onCreated: (message: string) => void;
}) {
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!label.trim()) {
      setError("Till label is required.");
      return;
    }

    setIsSaving(true);
    try {
      // The endpoint takes tenantId in the body as well as the branch in the path -
      // it's passed from the loaded business so the till can't be filed under a
      // different tenant than the branch it belongs to.
      await apiFetch(`/admin/branches/${branch.id}/tills`, {
        method: "POST",
        body: JSON.stringify({ label: label.trim(), tenantId }),
      });
      onCreated(`Till "${label.trim()}" added to ${branch.name}.`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create this till.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Modal title={`Add till — ${branch.name}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-dark-text">Till label</span>
          <input
            autoFocus
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="input"
            placeholder="Counter 1"
          />
        </label>

        {error && (
          <p className="banner-error">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={isSaving} className="btn-primary">
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Adding...
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                Add till
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}

