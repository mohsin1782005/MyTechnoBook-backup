"use client";

// Tax build (Tier 1): "a tenant should be able to configure one or more tax
// rates during setup or from settings" - this is that settings screen, a
// tab on Financial Tools (same low-frequency-housekeeping home as Fixed
// Assets/Fiscal Periods/etc., not a daily-use screen). Deliberately no
// hard delete anywhere - a rate already assigned to a product or referenced
// by a historical OrderItem/ReturnItem can never disappear (schema-level
// onDelete: Restrict backs this up), so only isActive toggling is offered,
// same pattern as Promotions.
import { useCallback, useEffect, useState } from "react";
import { PlusCircle, AlertCircle, Pencil, Ban, RotateCcw, Percent } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import type { TaxRate } from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import GuidanceBanner from "@/components/GuidanceBanner";

export default function TaxRatesTab() {
  const [rates, setRates] = useState<TaxRate[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<TaxRate | null>(null);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRates(await apiFetch<TaxRate[]>("/tax-rates"));
      setError(null);
    } catch {
      setError("Could not load tax rates.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  async function handleToggleActive(rate: TaxRate) {
    setActioningId(rate.id);
    setActionError(null);
    try {
      await apiFetch(`/tax-rates/${rate.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !rate.isActive }),
      });
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "Could not update this tax rate.");
    } finally {
      setActioningId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <GuidanceBanner id="financial-tools.tax-rates.intro" headline="Setting up tax rates">
        Create one rate per tax category your business needs (e.g. &ldquo;Standard
        VAT&rdquo; at 15%, &ldquo;Zero-rated&rdquo; at 0%) - whatever your country&apos;s
        rules require, nothing is hardcoded to any one country. Assign a rate to a
        product on its Product Detail page; products with no rate assigned are simply
        never taxed. Every sale calculates and shows tax automatically based on what&apos;s
        in the cart, and posts it to the Tax Payable account - see the Tax Report tab for
        what&apos;s been collected.
      </GuidanceBanner>
      <div className="flex justify-end">
        <button
          onClick={() => {
            setEditTarget(null);
            setIsFormOpen(true);
          }}
          className="btn-primary"
        >
          <PlusCircle className="h-4 w-4" />
          Create tax rate
        </button>
      </div>

      {error && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}
      {actionError && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {actionError}
        </p>
      )}

      <div className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-navy text-xs uppercase tracking-wide text-white">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3 text-right">Rate</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={4} className="px-4 py-8">
                  <Spinner label="Loading tax rates..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && rates.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-text">
                  No tax rates yet. Create one to start assigning tax to products.
                </td>
              </tr>
            )}
            {!isLoading &&
              rates.map((r, i) => (
                <tr
                  key={r.id}
                  className={`border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-dark-text">{r.name}</td>
                  <td className="px-4 py-3 text-right text-dark-text">
                    <span className="inline-flex items-center gap-0.5">
                      {Number(r.rate).toFixed(2)}
                      <Percent className="h-3.5 w-3.5" />
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={r.isActive ? "badge-success" : "badge-neutral"}>
                      {r.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => {
                          setEditTarget(r);
                          setIsFormOpen(true);
                        }}
                        className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-teal transition-colors duration-150 hover:bg-teal/10"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        onClick={() => handleToggleActive(r)}
                        disabled={actioningId === r.id}
                        className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
                          r.isActive
                            ? "text-error hover:bg-error-bg"
                            : "text-success hover:bg-success-bg"
                        }`}
                      >
                        {r.isActive ? (
                          <>
                            <Ban className="h-3.5 w-3.5" />
                            Deactivate
                          </>
                        ) : (
                          <>
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reactivate
                          </>
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {isFormOpen && (
        <TaxRateFormModal
          existing={editTarget}
          onClose={() => setIsFormOpen(false)}
          onSaved={async () => {
            setIsFormOpen(false);
            await load();
          }}
        />
      )}
    </div>
  );
}

function TaxRateFormModal({
  existing,
  onClose,
  onSaved,
}: {
  existing: TaxRate | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [rate, setRate] = useState(existing ? String(existing.rate) : "");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    const value = Number(rate);
    if (Number.isNaN(value) || value < 0 || value > 100) {
      setError("Enter a rate between 0 and 100.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (existing) {
        await apiFetch(`/tax-rates/${existing.id}`, {
          method: "PATCH",
          body: JSON.stringify({ name: name.trim(), rate: value }),
        });
      } else {
        await apiFetch("/tax-rates", {
          method: "POST",
          body: JSON.stringify({ name: name.trim(), rate: value }),
        });
      }
      await onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save this tax rate.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title={existing ? "Edit tax rate" : "Create tax rate"} onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Name</span>
          <input
            autoFocus
            required
            placeholder="e.g. Standard VAT"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Rate (%)</span>
          <input
            type="number"
            min={0}
            max={100}
            step="0.01"
            required
            placeholder="e.g. 15"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            className="input"
          />
          {existing && (
            <span className="text-xs text-muted-text">
              Changing this only affects future sales - past receipts and journal entries
              keep the rate that applied at the time.
            </span>
          )}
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
          <button type="submit" disabled={isSubmitting} className="btn-primary">
            {isSubmitting ? "Saving..." : existing ? "Save changes" : "Create tax rate"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
