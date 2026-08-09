"use client";

import { useState } from "react";
import { Check, X, Pencil, Loader2 } from "lucide-react";
import { ApiError } from "@/lib/api";

/**
 * UI-HIGH-05: click-to-edit numeric cell (Enter to save, Esc to cancel) -
 * used for the product catalog's unit price and the customer list's credit
 * limit, both high-frequency single-value edits that previously needed a
 * full modal round-trip.
 */
export default function InlineEditableNumber({
  value,
  formatDisplay,
  onSave,
  min = 0,
  label,
}: {
  value: number;
  formatDisplay: (n: number) => string;
  onSave: (n: number) => Promise<void>;
  min?: number;
  label: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!editing) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setDraft(String(value));
          setError(null);
          setEditing(true);
        }}
        className="group/inline flex items-center gap-1.5 text-left transition-colors duration-150 hover:text-teal"
        aria-label={`Edit ${label}`}
      >
        {formatDisplay(value)}
        <Pencil className="h-3 w-3 opacity-0 transition-opacity duration-150 group-hover/inline:opacity-100" />
      </button>
    );
  }

  async function commit() {
    const num = Number(draft);
    if (!Number.isFinite(num) || num < min) {
      setError(`Enter a number ${min === 0 ? ">= 0" : `>= ${min}`}`);
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      await onSave(num);
      setEditing(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-0.5" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1">
        <input
          autoFocus
          type="number"
          min={min}
          step="0.01"
          value={draft}
          disabled={isSaving}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setEditing(false);
          }}
          className="input w-24 !py-1 text-sm"
          aria-label={label}
        />
        <button
          type="button"
          onClick={commit}
          disabled={isSaving}
          className="text-success transition-colors duration-150 hover:text-success disabled:opacity-50"
          aria-label="Save"
        >
          {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          disabled={isSaving}
          className="text-muted-text transition-colors duration-150 hover:text-error disabled:opacity-50"
          aria-label="Cancel"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {error && <span className="text-xs text-error">{error}</span>}
    </div>
  );
}
