"use client";

// Tax build (Tier 1): "a basic tax report (tax collected over a period, by
// rate) should exist, since a business will need this for filing regardless
// of country." See accounting.service.ts's getTaxReport for the
// netTaxPayable-vs-byRate distinction this screen surfaces directly - the
// guidance banner below explains it in plain language.
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Download, Receipt } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatCurrency } from "@/lib/currency";
import { exportToCsv } from "@/lib/csvExport";
import type { Branch, TaxReport } from "@/lib/types";
import Spinner from "@/components/Spinner";
import GuidanceBanner from "@/components/GuidanceBanner";

function toDateInput(d: Date) {
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60 * 1000).toISOString().slice(0, 10);
}

export default function TaxReportTab({ branches }: { branches: Branch[] }) {
  const today = new Date();
  const monthAgo = new Date(today);
  monthAgo.setDate(monthAgo.getDate() - 30);

  const [fromDate, setFromDate] = useState(toDateInput(monthAgo));
  const [toDate, setToDate] = useState(toDateInput(today));
  const [branchId, setBranchId] = useState("");
  const [report, setReport] = useState<TaxReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const fromIso = new Date(`${fromDate}T00:00:00`).toISOString();
      const toIso = new Date(`${toDate}T23:59:59.999`).toISOString();
      const params = new URLSearchParams({ fromDate: fromIso, toDate: toIso });
      if (branchId) params.set("branchId", branchId);
      setReport(await apiFetch<TaxReport>(`/accounting/tax-report?${params}`));
      setError(null);
    } catch {
      setError("Could not load the tax report.");
    } finally {
      setIsLoading(false);
    }
  }, [fromDate, toDate, branchId]);

  // react-hooks/set-state-in-effect: no synchronous setState before the
  // first await inside the loader - isLoading starts true (see useState
  // above) and is re-armed by the filter inputs' own onChange below, not
  // here, same convention as the Admin dashboard's Overview tab.
  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  function handleExport() {
    if (!report) return;
    exportToCsv(
      `tax-report-${fromDate}-to-${toDate}`,
      ["Rate", "Rate %", "Taxable Sales", "Tax Collected", "Reversed by Returns", "Net Tax"],
      report.byRate.map((r) => [
        r.taxRateName,
        r.ratePct,
        r.taxableSales.toFixed(2),
        r.taxCollected.toFixed(2),
        r.taxReversedByReturns.toFixed(2),
        r.netTax.toFixed(2),
      ]),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <GuidanceBanner id="financial-tools.tax-report.intro" headline="Reading the tax report">
        <strong>Net Tax Payable</strong> is the ledger-accurate total - what&apos;s actually
        owed for this period, automatically correct for sales, returns, and voided sales
        alike. The table below breaks that down by rate so you can see which rate the tax
        came from; for a period you&apos;re actively checking (this week, this month) it
        will always match the total above. The one case they can disagree: re-checking a
        past period after a sale from back then gets voided today - the by-rate table
        updates to reflect that (voided &ldquo;as of now&rdquo;), while Net Tax Payable
        stays dated to what was actually owed during that past period. Trust Net Tax
        Payable as the real ledger figure for a given range.
      </GuidanceBanner>

      <div className="card flex flex-wrap items-end gap-4 p-5">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">From</span>
          <input
            type="date"
            value={fromDate}
            max={toDate}
            onChange={(e) => {
              setIsLoading(true);
              setFromDate(e.target.value);
            }}
            className="input"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">To</span>
          <input
            type="date"
            value={toDate}
            min={fromDate}
            onChange={(e) => {
              setIsLoading(true);
              setToDate(e.target.value);
            }}
            className="input"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Branch</span>
          <select
            value={branchId}
            onChange={(e) => {
              setIsLoading(true);
              setBranchId(e.target.value);
            }}
            className="input"
          >
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={handleExport}
          disabled={!report || report.byRate.length === 0}
          className="btn-secondary ml-auto disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          Export CSV
        </button>
      </div>

      {error && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      {isLoading ? (
        <div className="card p-8">
          <Spinner label="Loading tax report..." />
        </div>
      ) : (
        report && (
          <>
            <div className="card flex items-center gap-4 p-5 transition-shadow duration-150 hover:shadow-md">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-teal/10 text-teal">
                <Receipt className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm text-muted-text">Net Tax Payable (this period)</p>
                <p className="text-2xl font-bold text-navy">{formatCurrency(report.netTaxPayable)}</p>
              </div>
            </div>

            <div className="card overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-navy text-xs uppercase tracking-wide text-white">
                  <tr>
                    <th className="px-4 py-3">Rate</th>
                    <th className="px-4 py-3 text-right">Rate %</th>
                    <th className="px-4 py-3 text-right">Taxable sales</th>
                    <th className="px-4 py-3 text-right">Tax collected</th>
                    <th className="px-4 py-3 text-right">Reversed by returns</th>
                    <th className="px-4 py-3 text-right">Net tax</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byRate.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-text">
                        No taxed sales in this range.
                      </td>
                    </tr>
                  )}
                  {report.byRate.map((r, i) => (
                    <tr
                      key={r.taxRateId}
                      className={`border-t border-zinc-100 ${i % 2 === 1 ? "bg-light-grey/60" : "bg-white"}`}
                    >
                      <td className="px-4 py-3 font-medium text-dark-text">{r.taxRateName}</td>
                      <td className="px-4 py-3 text-right text-muted-text">{r.ratePct.toFixed(2)}%</td>
                      <td className="px-4 py-3 text-right text-dark-text">
                        {formatCurrency(r.taxableSales)}
                      </td>
                      <td className="px-4 py-3 text-right text-dark-text">
                        {formatCurrency(r.taxCollected)}
                      </td>
                      <td className="px-4 py-3 text-right text-dark-text">
                        {formatCurrency(r.taxReversedByReturns)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-navy">
                        {formatCurrency(r.netTax)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )
      )}
    </div>
  );
}
