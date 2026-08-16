"use client";

// Multi-currency build (Tier 2/3 #4): "a tenant should be able to accept
// CASH tendered in a currency other than its own base currency" - the
// real, common Zimbabwean retail scenario this client's actual business
// operates under (cash sales taken interchangeably in USD and local
// currency at a daily rate). Deliberately narrow: this configures which
// alternate currencies POS Checkout can offer and at what rate - the
// tenant's own Chart of Accounts/Journal Entries/reports stay
// single-currency throughout, unaffected. A tab on Financial Tools, same
// low-frequency-housekeeping home as Tax Rates (this component mirrors
// its shape closely on purpose).
import { useCallback, useEffect, useState } from "react";
import { PlusCircle, AlertCircle, Ban, RotateCcw, ArrowRightLeft } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { getAllCurrencies, getCurrentCurrency, type CurrencyOption } from "@/lib/currency";
import type { CurrencyRate } from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import GuidanceBanner from "@/components/GuidanceBanner";

export default function CurrencyRatesTab() {
  const [rates, setRates] = useState<CurrencyRate[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRates(await apiFetch<CurrencyRate[]>("/currency-rates"));
      setError(null);
    } catch {
      setError("Could not load currency rates.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  async function handleToggleActive(rate: CurrencyRate) {
    setActioningId(rate.id);
    setActionError(null);
    try {
      await apiFetch(`/currency-rates/${rate.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !rate.isActive }),
      });
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "Could not update this rate.");
    } finally {
      setActioningId(null);
    }
  }

  const baseCurrency = getCurrentCurrency();

  return (
    <div className="flex flex-col gap-4">
      <GuidanceBanner id="financial-tools.currency-rates.intro" headline="Accepting cash in more than one currency">
        Your business&apos;s own reporting currency is <strong>{baseCurrency}</strong> - every
        product price, report, and journal entry stays in {baseCurrency}, unaffected by
        anything here. This screen only controls what POS Checkout can offer a cashier when a
        customer pays CASH in a different currency (e.g. USD and a local currency side by
        side) - set today&apos;s rate, and the till shows the converted amount to collect.
        Update the rate whenever it changes; past sales keep the rate that applied at the
        time, so changing it never rewrites old receipts.
      </GuidanceBanner>
      <div className="flex justify-end">
        <button onClick={() => setIsFormOpen(true)} className="btn-primary">
          <PlusCircle className="h-4 w-4" />
          Add currency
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
              <th className="px-4 py-3">Currency</th>
              <th className="px-4 py-3 text-right">Rate (1 {baseCurrency} =)</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={4} className="px-4 py-8">
                  <Spinner label="Loading currency rates..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && rates.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-text">
                  No alternate currencies configured yet - POS Checkout only accepts{" "}
                  {baseCurrency} until one is added here.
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
                  <td className="px-4 py-3 font-medium text-dark-text">{r.currencyCode}</td>
                  <td className="px-4 py-3 text-right text-dark-text">
                    <span className="inline-flex items-center gap-1">
                      <ArrowRightLeft className="h-3.5 w-3.5 text-muted-text" />
                      {Number(r.rateToBase).toLocaleString()} {r.currencyCode}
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
                          setIsFormOpen(true);
                        }}
                        className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-teal transition-colors duration-150 hover:bg-teal/10"
                      >
                        Update rate
                      </button>
                      <button
                        onClick={() => handleToggleActive(r)}
                        disabled={actioningId === r.id}
                        className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
                          r.isActive ? "text-error hover:bg-error-bg" : "text-success hover:bg-success-bg"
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
        <CurrencyRateFormModal
          baseCurrency={baseCurrency}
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

function CurrencyRateFormModal({
  baseCurrency,
  onClose,
  onSaved,
}: {
  baseCurrency: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  // Hydration-mismatch gotcha (same as Register/Owner Dashboard's currency
  // selector): Node's ICU data (server render) and the browser's can
  // disagree on the exact currency list, so this is only ever populated
  // client-side, inside an effect - never during render.
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);
  const [currencyCode, setCurrencyCode] = useState("");
  const [rateToBase, setRateToBase] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    (async () => {
      setCurrencies(getAllCurrencies().filter((c) => c.code !== baseCurrency));
    })();
  }, [baseCurrency]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!currencyCode) {
      setError("Choose a currency.");
      return;
    }
    const value = Number(rateToBase);
    if (!value || value <= 0) {
      setError("Enter a rate greater than zero.");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch("/currency-rates", {
        method: "POST",
        body: JSON.stringify({ currencyCode, rateToBase: value }),
      });
      await onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save this rate.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Add / update a currency rate" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Currency</span>
          <select
            autoFocus
            required
            value={currencyCode}
            onChange={(e) => setCurrencyCode(e.target.value)}
            className="input"
          >
            <option value="">Select a currency…</option>
            {currencies.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} · {c.name}
              </option>
            ))}
          </select>
          <span className="text-xs text-muted-text">
            Already configured? Picking the same currency again updates its rate instead of
            creating a duplicate.
          </span>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">
            Rate - how many units of that currency equal 1 {baseCurrency}
          </span>
          <input
            type="number"
            min={0}
            step="0.000001"
            required
            placeholder="e.g. 13500"
            value={rateToBase}
            onChange={(e) => setRateToBase(e.target.value)}
            className="input"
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
          <button type="submit" disabled={isSubmitting} className="btn-primary">
            {isSubmitting ? "Saving..." : "Save rate"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
