"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Landmark,
  Building2,
  CalendarRange,
  ArrowLeftRight,
  PiggyBank,
  Repeat,
  PlusCircle,
  AlertCircle,
  ShieldAlert,
  ArrowLeft,
  CheckCircle2,
  Lock,
  Unlock,
  Link2,
  Link2Off,
  Trash2,
  BarChart3,
  PlayCircle,
  Percent,
  Receipt,
  Scale,
  Coins,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import { formatCurrency } from "@/lib/currency";
import type {
  Branch,
  ChartOfAccount,
  DepreciationMethod,
  FixedAsset,
  FiscalPeriod,
  BankStatementEntry,
  Budget,
  BudgetVariance,
  RecurringFrequency,
  RecurringTransaction,
} from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import DashboardLayout from "@/components/DashboardLayout";
import GuidanceBanner from "@/components/GuidanceBanner";
import TaxRatesTab from "@/components/TaxRatesTab";
import TaxReportTab from "@/components/TaxReportTab";
import OpeningBalancesTab from "@/components/OpeningBalancesTab";
import CurrencyRatesTab from "@/components/CurrencyRatesTab";

type Tab =
  | "assets"
  | "periods"
  | "reconciliation"
  | "budgets"
  | "recurring"
  | "taxRates"
  | "taxReport"
  | "openingBalances"
  | "currencyRates";

export default function FinancialToolsPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [tab, setTab] = useState<Tab>("assets");

  const [branches, setBranches] = useState<Branch[]>([]);
  const [accounts, setAccounts] = useState<ChartOfAccount[]>([]);
  const [refLoaded, setRefLoaded] = useState(false);

  useEffect(() => {
    if (!session) return;
    (async () => {
      try {
        const [branchData, accountData] = await Promise.all([
          apiFetch<Branch[]>("/branches"),
          apiFetch<ChartOfAccount[]>("/accounting/chart-of-accounts"),
        ]);
        setBranches(branchData);
        setAccounts(accountData);
      } catch {
        // Non-fatal: the individual tabs still work, just without name resolution.
      } finally {
        setRefLoaded(true);
      }
    })();
  }, [session]);

  if (!session) return null;

  if (session.user.role !== "ADMIN") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-error-bg">
          <ShieldAlert className="h-7 w-7 text-error" />
        </div>
        <h1 className="text-xl font-semibold text-navy">Restricted area</h1>
        <p className="max-w-sm text-center text-sm text-muted-text">
          Only a business admin can view financial tools.
        </p>
        <button
          onClick={() => router.push(dashboardPathForRole(session.user.role))}
          className="btn-secondary"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to your dashboard
        </button>
      </div>
    );
  }

  const branchName = (id: string) => branches.find((b) => b.id === id)?.name ?? "Unknown branch";

  return (
    <DashboardLayout session={session}>
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <Landmark className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Financial Tools</h1>
            <p className="text-sm text-muted-text">
              Fixed assets, fiscal periods, bank reconciliation, budgets, and recurring
              transactions
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 border-b border-zinc-200">
          <TabButton
            active={tab === "assets"}
            onClick={() => setTab("assets")}
            icon={<Building2 className="h-4 w-4" />}
          >
            Fixed Assets
          </TabButton>
          <TabButton
            active={tab === "periods"}
            onClick={() => setTab("periods")}
            icon={<CalendarRange className="h-4 w-4" />}
          >
            Fiscal Periods
          </TabButton>
          <TabButton
            active={tab === "reconciliation"}
            onClick={() => setTab("reconciliation")}
            icon={<ArrowLeftRight className="h-4 w-4" />}
          >
            Bank Reconciliation
          </TabButton>
          <TabButton
            active={tab === "budgets"}
            onClick={() => setTab("budgets")}
            icon={<PiggyBank className="h-4 w-4" />}
          >
            Budgets
          </TabButton>
          <TabButton
            active={tab === "recurring"}
            onClick={() => setTab("recurring")}
            icon={<Repeat className="h-4 w-4" />}
          >
            Recurring Transactions
          </TabButton>
          <TabButton
            active={tab === "taxRates"}
            onClick={() => setTab("taxRates")}
            icon={<Percent className="h-4 w-4" />}
          >
            Tax Rates
          </TabButton>
          <TabButton
            active={tab === "taxReport"}
            onClick={() => setTab("taxReport")}
            icon={<Receipt className="h-4 w-4" />}
          >
            Tax Report
          </TabButton>
          <TabButton
            active={tab === "openingBalances"}
            onClick={() => setTab("openingBalances")}
            icon={<Scale className="h-4 w-4" />}
          >
            Opening Balances
          </TabButton>
          <TabButton
            active={tab === "currencyRates"}
            onClick={() => setTab("currencyRates")}
            icon={<Coins className="h-4 w-4" />}
          >
            Currency Rates
          </TabButton>
        </div>

        {!refLoaded ? (
          <Spinner label="Loading..." />
        ) : (
          <>
            {tab === "assets" && <FixedAssetsTab branches={branches} branchName={branchName} />}
            {tab === "periods" && <FiscalPeriodsTab />}
            {tab === "reconciliation" && <BankReconciliationTab accounts={accounts} />}
            {tab === "budgets" && <BudgetsTab accounts={accounts} />}
            {tab === "recurring" && <RecurringTransactionsTab accounts={accounts} />}
            {tab === "taxRates" && <TaxRatesTab />}
            {tab === "taxReport" && <TaxReportTab branches={branches} />}
            {tab === "openingBalances" && <OpeningBalancesTab accounts={accounts} />}
            {tab === "currencyRates" && <CurrencyRatesTab />}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors duration-150 ${
        active
          ? "border-teal text-teal"
          : "border-transparent text-muted-text hover:border-zinc-300 hover:text-dark-text"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Fixed Assets                                                        */
/* ------------------------------------------------------------------ */

function FixedAssetsTab({
  branches,
  branchName,
}: {
  branches: Branch[];
  branchName: (id: string) => string;
}) {
  const [assets, setAssets] = useState<FixedAsset[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"" | "active" | "disposed">("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("isActive", statusFilter === "active" ? "true" : "false");
      const qs = params.toString();
      setAssets(await apiFetch<FixedAsset[]>(`/fixed-assets${qs ? `?${qs}` : ""}`));
      setError(null);
    } catch {
      setError("Could not load fixed assets.");
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  async function handleAction(id: string, action: "depreciate" | "dispose") {
    setActioningId(id);
    setActionError(null);
    try {
      await apiFetch(`/fixed-assets/${id}/${action}`, { method: "POST" });
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "That action could not be completed.");
    } finally {
      setActioningId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <GuidanceBanner id="financial-tools.fixed-assets.intro" headline="Tracking equipment and other long-term purchases">
        Register something the business owns for the long term (a delivery vehicle,
        shelving, a till) here to track its value over time. If it uses straight-line
        depreciation, its value doesn&apos;t drop on its own on a schedule - click
        Depreciate on it when you&apos;re ready to post a period&apos;s worth, and the
        correct accounting entry is posted automatically at that point.
      </GuidanceBanner>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Status</span>
          <select
            value={statusFilter}
            onChange={(e) => {
              setIsLoading(true);
              setStatusFilter(e.target.value as "" | "active" | "disposed");
            }}
            className="input"
          >
            <option value="">All assets</option>
            <option value="active">Active</option>
            <option value="disposed">Disposed</option>
          </select>
        </label>
        <button onClick={() => setIsCreateOpen(true)} className="btn-primary">
          <PlusCircle className="h-4 w-4" />
          Register asset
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
              <th className="px-4 py-3">Branch</th>
              <th className="px-4 py-3">Method</th>
              <th className="px-4 py-3 text-right">Purchase price</th>
              <th className="px-4 py-3 text-right">Current value</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={7} className="px-4 py-8">
                  <Spinner label="Loading fixed assets..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && assets.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted-text">
                  No fixed assets registered yet.
                </td>
              </tr>
            )}
            {!isLoading &&
              assets.map((a, i) => (
                <tr
                  key={a.id}
                  className={`border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-dark-text">{a.name}</td>
                  <td className="px-4 py-3 text-muted-text">{branchName(a.branchId)}</td>
                  <td className="px-4 py-3 text-muted-text">
                    {a.depreciationMethod === "STRAIGHT_LINE"
                      ? `Straight-line (${a.usefulLifeMonths} mo)`
                      : "None"}
                  </td>
                  <td className="px-4 py-3 text-right text-dark-text">
                    {formatCurrency(a.purchasePrice)}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-navy">
                    {formatCurrency(a.currentValue)}
                  </td>
                  <td className="px-4 py-3">
                    <span className={a.isActive ? "badge-success" : "badge-neutral"}>
                      {a.isActive ? "Active" : "Disposed"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {a.isActive ? (
                        <>
                          <button
                            disabled={
                              actioningId === a.id ||
                              a.depreciationMethod !== "STRAIGHT_LINE" ||
                              Number(a.currentValue) <= 0
                            }
                            onClick={() => handleAction(a.id, "depreciate")}
                            className="btn-secondary !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Depreciate
                          </button>
                          <button
                            disabled={actioningId === a.id}
                            onClick={() => handleAction(a.id, "dispose")}
                            className="btn-danger !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Dispose
                          </button>
                        </>
                      ) : (
                        <span className="text-muted-text">—</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {isCreateOpen && (
        <RegisterAssetModal
          branches={branches}
          onClose={() => setIsCreateOpen(false)}
          onCreated={async () => {
            setIsCreateOpen(false);
            await load();
          }}
        />
      )}
    </div>
  );
}

function RegisterAssetModal({
  branches,
  onClose,
  onCreated,
}: {
  branches: Branch[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [branchId, setBranchId] = useState("");
  const [purchasePrice, setPurchasePrice] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [depreciationMethod, setDepreciationMethod] = useState<DepreciationMethod>(
    "STRAIGHT_LINE",
  );
  const [usefulLifeMonths, setUsefulLifeMonths] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim() || !branchId) {
      setError("Name and branch are required.");
      return;
    }
    const price = Number(purchasePrice);
    if (!price || price <= 0) {
      setError("Enter a purchase price greater than zero.");
      return;
    }
    let usefulLife: number | undefined;
    if (depreciationMethod === "STRAIGHT_LINE") {
      usefulLife = Number(usefulLifeMonths);
      if (!usefulLife || usefulLife <= 0) {
        setError("Enter a useful life in months greater than zero.");
        return;
      }
    }

    setIsSubmitting(true);
    try {
      await apiFetch("/fixed-assets", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          branchId,
          purchasePrice: price,
          purchaseDate: new Date(purchaseDate).toISOString(),
          depreciationMethod,
          ...(usefulLife !== undefined ? { usefulLifeMonths: usefulLife } : {}),
        }),
      });
      await onCreated();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not register this asset.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Register fixed asset" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Name</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="input" />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Branch</span>
          <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="input">
            <option value="">Select a branch...</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Purchase price</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={purchasePrice}
              onChange={(e) => setPurchasePrice(e.target.value)}
              className="input"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Purchase date</span>
            <input
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              className="input"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Depreciation method</span>
          <select
            value={depreciationMethod}
            onChange={(e) => setDepreciationMethod(e.target.value as DepreciationMethod)}
            className="input"
          >
            <option value="STRAIGHT_LINE">Straight-line</option>
            <option value="NONE">None</option>
          </select>
        </label>

        {depreciationMethod === "STRAIGHT_LINE" && (
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Useful life (months)</span>
            <input
              type="number"
              min={1}
              step="1"
              value={usefulLifeMonths}
              onChange={(e) => setUsefulLifeMonths(e.target.value)}
              className="input"
            />
          </label>
        )}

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
            {isSubmitting ? "Registering..." : "Register asset"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Fiscal Periods                                                      */
/* ------------------------------------------------------------------ */

function FiscalPeriodsTab() {
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // Period-locking build (Tier 2/3 #3): closing now has real teeth (see the
  // guidance banner above), so it gets a confirm step - reopen doesn't,
  // since reopening only restores capability and carries no risk of its
  // own.
  const [closeTarget, setCloseTarget] = useState<FiscalPeriod | null>(null);

  const load = useCallback(async () => {
    try {
      setPeriods(await apiFetch<FiscalPeriod[]>("/fiscal-periods"));
      setError(null);
    } catch {
      setError("Could not load fiscal periods.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  async function handleAction(id: string, action: "close" | "reopen") {
    setActioningId(id);
    setActionError(null);
    try {
      await apiFetch(`/fiscal-periods/${id}/${action}`, { method: "POST" });
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "That action could not be completed.");
    } finally {
      setActioningId(null);
    }
  }

  async function handleConfirmClose() {
    if (!closeTarget) return;
    const id = closeTarget.id;
    setCloseTarget(null);
    await handleAction(id, "close");
  }

  return (
    <div className="flex flex-col gap-4">
      <GuidanceBanner id="financial-tools.fiscal-periods.intro" headline="What closing a fiscal period actually does">
        Closing a period locks it: no sale, payment, purchase order, return, or other
        financial posting dated inside it can be recorded while it&apos;s closed - the
        request is rejected with a clear message pointing at this screen. Reopen the period
        first if a late entry genuinely needs to land inside it, post it, then close the
        period again. This applies to every financial action in the system at once,
        since they all post through the same accounting engine underneath.
      </GuidanceBanner>
      <div className="flex justify-end">
        <button onClick={() => setIsCreateOpen(true)} className="btn-primary">
          <PlusCircle className="h-4 w-4" />
          Create period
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
              <th className="px-4 py-3">Start</th>
              <th className="px-4 py-3">End</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={5} className="px-4 py-8">
                  <Spinner label="Loading fiscal periods..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && periods.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-text">
                  No fiscal periods yet.
                </td>
              </tr>
            )}
            {!isLoading &&
              periods.map((p, i) => (
                <tr
                  key={p.id}
                  className={`border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-dark-text">{p.name}</td>
                  <td className="px-4 py-3 text-muted-text">
                    {new Date(p.startDate).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-muted-text">
                    {new Date(p.endDate).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">
                    <span className={p.isClosed ? "badge-neutral" : "badge-success"}>
                      {p.isClosed ? "Closed" : "Open"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {p.isClosed ? (
                        <button
                          disabled={actioningId === p.id}
                          onClick={() => handleAction(p.id, "reopen")}
                          className="btn-secondary !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          Reopen
                        </button>
                      ) : (
                        <button
                          disabled={actioningId === p.id}
                          onClick={() => setCloseTarget(p)}
                          className="btn-secondary !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          Close
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {isCreateOpen && (
        <CreatePeriodModal
          onClose={() => setIsCreateOpen(false)}
          onCreated={async () => {
            setIsCreateOpen(false);
            await load();
          }}
        />
      )}

      {closeTarget && (
        <Modal title="Close this fiscal period?" onClose={() => setCloseTarget(null)}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-dark-text">
              Closing <strong>{closeTarget.name}</strong> (
              {new Date(closeTarget.startDate).toLocaleDateString()} –{" "}
              {new Date(closeTarget.endDate).toLocaleDateString()}) will block every new sale,
              purchase order, return, cheque, and other financial posting dated inside this range
              until it&apos;s reopened.
            </p>
            {new Date() >= new Date(closeTarget.startDate) && new Date() <= new Date(closeTarget.endDate) && (
              <p className="banner-warning">
                <AlertCircle className="h-4 w-4 shrink-0" />
                This period includes today - closing it will block new sales made today too,
                right now, until it&apos;s reopened.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCloseTarget(null)} className="btn-secondary">
                Cancel
              </button>
              <button type="button" onClick={handleConfirmClose} className="btn-danger">
                <Lock className="h-4 w-4" />
                Close period
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function CreatePeriodModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim() || !startDate || !endDate) {
      setError("Name, start date, and end date are required.");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch("/fiscal-periods", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          startDate: new Date(startDate).toISOString(),
          endDate: new Date(endDate).toISOString(),
        }),
      });
      await onCreated();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create this fiscal period.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Create fiscal period" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Name</span>
          <input
            autoFocus
            placeholder="e.g. FY2026 Q1"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Start date</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">End date</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="input"
            />
          </label>
        </div>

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
            {isSubmitting ? "Creating..." : "Create period"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Bank Reconciliation                                                 */
/* ------------------------------------------------------------------ */

function BankReconciliationTab({ accounts }: { accounts: ChartOfAccount[] }) {
  const [entries, setEntries] = useState<BankStatementEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reconciledFilter, setReconciledFilter] = useState<"" | "yes" | "no">("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [matchingEntry, setMatchingEntry] = useState<BankStatementEntry | null>(null);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (reconciledFilter) params.set("isReconciled", reconciledFilter === "yes" ? "true" : "false");
      const qs = params.toString();
      setEntries(await apiFetch<BankStatementEntry[]>(`/bank-statement-entries${qs ? `?${qs}` : ""}`));
      setError(null);
    } catch {
      setError("Could not load bank statement entries.");
    } finally {
      setIsLoading(false);
    }
  }, [reconciledFilter]);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  async function handleUnmatch(id: string) {
    setActioningId(id);
    setActionError(null);
    try {
      await apiFetch(`/bank-statement-entries/${id}/unmatch`, { method: "POST" });
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "That action could not be completed.");
    } finally {
      setActioningId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <GuidanceBanner id="financial-tools.bank-reconciliation.intro" headline="Bank Reconciliation is manual entry, matched by hand">
        There&apos;s no automatic bank feed connected here - each line from your bank
        statement is entered by hand: which account, the date, a description, and the
        amount. To mark one as reconciled, find its matching entry on the Journal Entries
        tab, expand it, and click Copy next to its ID, then paste that into Match here.
        It&apos;s a manual, line-by-line process today, not an automatic sync - but every
        entry you&apos;ve recorded stays visible with a clear Reconciled/Pending status
        either way.
      </GuidanceBanner>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Reconciled</span>
          <select
            value={reconciledFilter}
            onChange={(e) => {
              setIsLoading(true);
              setReconciledFilter(e.target.value as "" | "yes" | "no");
            }}
            className="input"
          >
            <option value="">All entries</option>
            <option value="yes">Reconciled</option>
            <option value="no">Unreconciled</option>
          </select>
        </label>
        <button onClick={() => setIsCreateOpen(true)} className="btn-primary">
          <PlusCircle className="h-4 w-4" />
          Record statement entry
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
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Description</th>
              <th className="px-4 py-3">Account</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3">Reconciled</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={6} className="px-4 py-8">
                  <Spinner label="Loading bank statement entries..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && entries.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-text">
                  No bank statement entries yet.
                </td>
              </tr>
            )}
            {!isLoading &&
              entries.map((entry, i) => (
                <tr
                  key={entry.id}
                  className={`border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                  }`}
                >
                  <td className="px-4 py-3 text-muted-text">
                    {new Date(entry.date).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-dark-text">{entry.description}</td>
                  <td className="px-4 py-3 text-muted-text">
                    {entry.account.code} · {entry.account.name}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-navy">
                    {formatCurrency(entry.amount)}
                  </td>
                  <td className="px-4 py-3">
                    <span className={entry.isReconciled ? "badge-success" : "badge-warning"}>
                      {entry.isReconciled ? "Reconciled" : "Pending"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {entry.isReconciled ? (
                        <button
                          disabled={actioningId === entry.id}
                          onClick={() => handleUnmatch(entry.id)}
                          className="btn-secondary !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Link2Off className="h-3.5 w-3.5" />
                          Unmatch
                        </button>
                      ) : (
                        <button
                          disabled={actioningId === entry.id}
                          onClick={() => setMatchingEntry(entry)}
                          className="btn-secondary !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          Match
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {isCreateOpen && (
        <RecordStatementEntryModal
          accounts={accounts}
          onClose={() => setIsCreateOpen(false)}
          onCreated={async () => {
            setIsCreateOpen(false);
            await load();
          }}
        />
      )}

      {matchingEntry && (
        <MatchEntryModal
          entry={matchingEntry}
          onClose={() => setMatchingEntry(null)}
          onMatched={async () => {
            setMatchingEntry(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

function RecordStatementEntryModal({
  accounts,
  onClose,
  onCreated,
}: {
  accounts: ChartOfAccount[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!accountId || !description.trim()) {
      setError("Account and description are required.");
      return;
    }
    const value = Number(amount);
    if (!value) {
      setError("Enter a non-zero amount.");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch("/bank-statement-entries", {
        method: "POST",
        body: JSON.stringify({
          accountId,
          date: new Date(date).toISOString(),
          description: description.trim(),
          amount: value,
        }),
      });
      await onCreated();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not record this statement entry.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Record bank statement entry" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Account</span>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="input">
            <option value="">Select an account...</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Description</span>
          <input
            autoFocus
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="input"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Amount</span>
            <input
              type="number"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="input"
            />
          </label>
        </div>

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
            {isSubmitting ? "Recording..." : "Record entry"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function MatchEntryModal({
  entry,
  onClose,
  onMatched,
}: {
  entry: BankStatementEntry;
  onClose: () => void;
  onMatched: () => Promise<void>;
}) {
  const [journalEntryId, setJournalEntryId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!journalEntryId.trim()) {
      setError("Enter a journal entry ID.");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch(`/bank-statement-entries/${entry.id}/match`, {
        method: "POST",
        body: JSON.stringify({ journalEntryId: journalEntryId.trim() }),
      });
      await onMatched();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not match this entry.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Match to journal entry" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <p className="text-sm text-muted-text">
          Matching <span className="font-medium text-dark-text">{entry.description}</span> (
          {formatCurrency(entry.amount)}) against account {entry.account.code} · {entry.account.name}.
          Find it on the Accounting Dashboard&apos;s Journal Entries tab - expand the
          matching entry and click Copy next to its ID.
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Journal entry ID</span>
          <input
            autoFocus
            value={journalEntryId}
            onChange={(e) => setJournalEntryId(e.target.value)}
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
            {isSubmitting ? "Matching..." : "Match"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Budgets                                                             */
/* ------------------------------------------------------------------ */

function BudgetsTab({ accounts }: { accounts: ChartOfAccount[] }) {
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [varianceBudget, setVarianceBudget] = useState<Budget | null>(null);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setBudgets(await apiFetch<Budget[]>("/budgets"));
      setError(null);
    } catch {
      setError("Could not load budgets.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  async function handleDelete(id: string) {
    setActioningId(id);
    setActionError(null);
    try {
      await apiFetch(`/budgets/${id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "Could not delete this budget.");
    } finally {
      setActioningId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <GuidanceBanner id="financial-tools.budgets.intro" headline="Setting a budget and checking variance">
        A budget here is just a target amount you set for one account over a period you
        name yourself (e.g. &ldquo;August 2026&rdquo;) - it doesn&apos;t enforce anything or
        stop spending. To see how actual activity compares, click Variance on a budget and
        enter the date range that period covers; it totals everything posted to that
        account in that range and shows the difference.
      </GuidanceBanner>
      <div className="flex justify-end">
        <button onClick={() => setIsCreateOpen(true)} className="btn-primary">
          <PlusCircle className="h-4 w-4" />
          Create budget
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
              <th className="px-4 py-3">Account</th>
              <th className="px-4 py-3">Period</th>
              <th className="px-4 py-3 text-right">Budgeted amount</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={4} className="px-4 py-8">
                  <Spinner label="Loading budgets..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && budgets.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-text">
                  No budgets yet.
                </td>
              </tr>
            )}
            {!isLoading &&
              budgets.map((b, i) => (
                <tr
                  key={b.id}
                  className={`border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-dark-text">
                    {b.account.code} · {b.account.name}
                  </td>
                  <td className="px-4 py-3 text-muted-text">{b.periodName}</td>
                  <td className="px-4 py-3 text-right text-navy">{formatCurrency(b.amount)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => setVarianceBudget(b)}
                        className="btn-secondary !px-2 !py-1 text-xs"
                      >
                        <BarChart3 className="h-3.5 w-3.5" />
                        Variance
                      </button>
                      <button
                        disabled={actioningId === b.id}
                        onClick={() => handleDelete(b.id)}
                        className="btn-danger !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {isCreateOpen && (
        <CreateBudgetModal
          accounts={accounts}
          onClose={() => setIsCreateOpen(false)}
          onCreated={async () => {
            setIsCreateOpen(false);
            await load();
          }}
        />
      )}

      {varianceBudget && (
        <BudgetVarianceModal budget={varianceBudget} onClose={() => setVarianceBudget(null)} />
      )}
    </div>
  );
}

function CreateBudgetModal({
  accounts,
  onClose,
  onCreated,
}: {
  accounts: ChartOfAccount[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [accountId, setAccountId] = useState("");
  const [periodName, setPeriodName] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!accountId || !periodName.trim()) {
      setError("Account and period name are required.");
      return;
    }
    const value = Number(amount);
    if (!value || value <= 0) {
      setError("Enter a budgeted amount greater than zero.");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch("/budgets", {
        method: "POST",
        body: JSON.stringify({ accountId, periodName: periodName.trim(), amount: value }),
      });
      await onCreated();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create this budget.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Create budget" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Account</span>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="input">
            <option value="">Select an account...</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Period name</span>
          <input
            autoFocus
            placeholder="e.g. 2026-Q1"
            value={periodName}
            onChange={(e) => setPeriodName(e.target.value)}
            className="input"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Budgeted amount</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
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
            {isSubmitting ? "Creating..." : "Create budget"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function BudgetVarianceModal({ budget, onClose }: { budget: Budget; onClose: () => void }) {
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [result, setResult] = useState<BudgetVariance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  async function handleCalculate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);

    if (!fromDate || !toDate) {
      setError("From and to dates are required.");
      return;
    }

    setIsLoading(true);
    try {
      const params = new URLSearchParams({
        accountId: budget.accountId,
        periodName: budget.periodName,
        fromDate: new Date(fromDate).toISOString(),
        toDate: new Date(toDate).toISOString(),
      });
      setResult(await apiFetch<BudgetVariance>(`/budgets/variance?${params.toString()}`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not calculate variance.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <Modal
      title={`Variance · ${budget.account.code} · ${budget.periodName}`}
      onClose={onClose}
    >
      <form onSubmit={handleCalculate} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">From date</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="input"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">To date</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="input"
            />
          </label>
        </div>

        {error && (
          <p className="banner-error">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </p>
        )}

        {result && (
          <div className="card flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-text">Budgeted</span>
              <span className="font-medium text-dark-text">{formatCurrency(result.budgeted)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-text">Actual</span>
              <span className="font-medium text-dark-text">{formatCurrency(result.actual)}</span>
            </div>
            <div className="flex items-center justify-between border-t border-zinc-100 pt-2 text-sm">
              <span className="text-muted-text">Variance</span>
              <span
                className={`font-semibold ${result.variance > 0 ? "text-error" : "text-success"}`}
              >
                {formatCurrency(result.variance)}
              </span>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">
            Close
          </button>
          <button type="submit" disabled={isLoading} className="btn-primary">
            {isLoading ? "Calculating..." : "Calculate"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Recurring Transactions                                              */
/* ------------------------------------------------------------------ */

function RecurringTransactionsTab({ accounts }: { accounts: ChartOfAccount[] }) {
  const [txns, setTxns] = useState<RecurringTransaction[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<"" | "active" | "inactive">("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [actioningId, setActioningId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [runMessage, setRunMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (activeFilter) params.set("isActive", activeFilter === "active" ? "true" : "false");
      const qs = params.toString();
      setTxns(await apiFetch<RecurringTransaction[]>(`/recurring-transactions${qs ? `?${qs}` : ""}`));
      setError(null);
    } catch {
      setError("Could not load recurring transactions.");
    } finally {
      setIsLoading(false);
    }
  }, [activeFilter]);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  async function handleDeactivate(id: string) {
    setActioningId(id);
    setActionError(null);
    try {
      await apiFetch(`/recurring-transactions/${id}/deactivate`, { method: "POST" });
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "Could not deactivate this transaction.");
    } finally {
      setActioningId(null);
    }
  }

  async function handleRunDue() {
    setIsRunning(true);
    setRunMessage(null);
    setActionError(null);
    try {
      const result = await apiFetch<{ processedCount: number }>("/recurring-transactions/run-due", {
        method: "POST",
      });
      setRunMessage(
        result.processedCount === 0
          ? "No recurring transactions are due right now."
          : `Processed ${result.processedCount} due transaction${result.processedCount === 1 ? "" : "s"}.`,
      );
      await load();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "Could not run due transactions.");
    } finally {
      setIsRunning(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <GuidanceBanner id="financial-tools.recurring-transactions.intro" headline="Recurring transactions need a manual run">
        Set up something that repeats on a schedule (rent, a subscription) with how often
        it happens and its next due date. Nothing runs automatically in the background on a
        timer, though - due transactions only post once someone clicks &ldquo;Run due
        now&rdquo;, which then also moves each one&apos;s next-due date forward.
      </GuidanceBanner>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Status</span>
          <select
            value={activeFilter}
            onChange={(e) => {
              setIsLoading(true);
              setActiveFilter(e.target.value as "" | "active" | "inactive");
            }}
            className="input"
          >
            <option value="">All transactions</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
        <div className="flex items-center gap-2">
          <button
            onClick={handleRunDue}
            disabled={isRunning}
            className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
          >
            <PlayCircle className="h-4 w-4" />
            {isRunning ? "Running..." : "Run due now"}
          </button>
          <button onClick={() => setIsCreateOpen(true)} className="btn-primary">
            <PlusCircle className="h-4 w-4" />
            Create recurring transaction
          </button>
        </div>
      </div>

      {runMessage && (
        <p className="banner-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {runMessage}
        </p>
      )}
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
              <th className="px-4 py-3">Description</th>
              <th className="px-4 py-3">Account</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3">Frequency</th>
              <th className="px-4 py-3">Next run</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={7} className="px-4 py-8">
                  <Spinner label="Loading recurring transactions..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && txns.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted-text">
                  No recurring transactions yet.
                </td>
              </tr>
            )}
            {!isLoading &&
              txns.map((t, i) => (
                <tr
                  key={t.id}
                  className={`border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-dark-text">{t.description}</td>
                  <td className="px-4 py-3 text-muted-text">
                    {t.account.code} · {t.account.name}
                  </td>
                  <td className="px-4 py-3 text-right text-navy">{formatCurrency(t.amount)}</td>
                  <td className="px-4 py-3 text-muted-text">{t.frequency}</td>
                  <td className="px-4 py-3 text-muted-text">
                    {new Date(t.nextRunDate).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">
                    <span className={t.isActive ? "badge-success" : "badge-neutral"}>
                      {t.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {t.isActive ? (
                        <button
                          disabled={actioningId === t.id}
                          onClick={() => handleDeactivate(t.id)}
                          className="btn-danger !px-2 !py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Deactivate
                        </button>
                      ) : (
                        <span className="text-muted-text">—</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {isCreateOpen && (
        <CreateRecurringModal
          accounts={accounts}
          onClose={() => setIsCreateOpen(false)}
          onCreated={async () => {
            setIsCreateOpen(false);
            await load();
          }}
        />
      )}
    </div>
  );
}

function CreateRecurringModal({
  accounts,
  onClose,
  onCreated,
}: {
  accounts: ChartOfAccount[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [accountId, setAccountId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [frequency, setFrequency] = useState<RecurringFrequency>("MONTHLY");
  const [nextRunDate, setNextRunDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!accountId || !description.trim()) {
      setError("Account and description are required.");
      return;
    }
    const value = Number(amount);
    if (!value || value <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch("/recurring-transactions", {
        method: "POST",
        body: JSON.stringify({
          accountId,
          description: description.trim(),
          amount: value,
          frequency,
          nextRunDate: new Date(nextRunDate).toISOString(),
        }),
      });
      await onCreated();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create this recurring transaction.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal title="Create recurring transaction" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Account to debit</span>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="input">
            <option value="">Select an account...</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Description</span>
          <input
            autoFocus
            placeholder="e.g. Monthly rent"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="input"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Amount</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="input"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Frequency</span>
            <select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
              className="input"
            >
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
              <option value="YEARLY">Yearly</option>
            </select>
          </label>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Next run date</span>
          <input
            type="date"
            value={nextRunDate}
            onChange={(e) => setNextRunDate(e.target.value)}
            className="input"
          />
        </label>

        <p className="text-xs text-muted-text">
          Each run posts Dr {"{selected account}"} / Cr 1010 Bank, then advances the next run date.
        </p>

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
            {isSubmitting ? "Creating..." : "Create"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
