"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calculator,
  BookOpen,
  ScrollText,
  Scale,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  ArrowLeft,
  Download,
  RefreshCw,
  Wrench,
  CheckCircle2,
  FileBarChart2,
  Info,
  Copy,
  Check,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { dashboardPathForRole } from "@/lib/auth";
import { formatCurrency } from "@/lib/currency";
import { exportToCsv } from "@/lib/csvExport";
import { isInTrial } from "@/lib/trial";
import type { ChartOfAccount, JournalEntryWithLines, TrialBalanceRow } from "@/lib/types";
import Spinner from "@/components/Spinner";
import DashboardLayout from "@/components/DashboardLayout";
import FinancialStatementsTab from "@/components/FinancialStatementsTab";
import TrialUpgradeGate from "@/components/TrialUpgradeGate";
import GuidanceBanner from "@/components/GuidanceBanner";

type Tab = "chart" | "journal" | "trial" | "statements";

const REFERENCE_TYPE_LABELS: Record<"" | string, string> = {
  "": "All reference types",
  ORDER: "Order",
  ORDER_VOID: "Order Void",
  CREDIT_PAYMENT: "Credit Payment",
  STOCK_TRANSFER: "Stock Transfer",
  MANUAL: "Manual",
  PURCHASE_ORDER: "Purchase Order",
  SUPPLIER_PAYMENT: "Supplier Payment",
  RETURN: "Return",
  DEPRECIATION: "Depreciation",
  RECURRING_TRANSACTION: "Recurring Transaction",
};

// UI-MED-07: journal entries only showed a reference type + id, forcing a
// manual cross-reference - links to the relevant screen instead. Not a
// deep link to the exact record: Orders/Returns/Purchase Orders/Transfers
// are list+expandable-row screens with no per-id detail route to link to,
// so this goes to the list, same as the task itself specifies (ORDER ->
// /orders, PURCHASE_ORDER -> /purchase-orders, etc.).
const REFERENCE_TYPE_ROUTE: Partial<Record<string, string>> = {
  ORDER: "/orders",
  ORDER_VOID: "/orders",
  CREDIT_PAYMENT: "/customers",
  STOCK_TRANSFER: "/transfers",
  PURCHASE_ORDER: "/purchase-orders",
  SUPPLIER_PAYMENT: "/suppliers",
  RETURN: "/returns",
  DEPRECIATION: "/financial-tools",
  RECURRING_TRANSACTION: "/financial-tools",
};

export default function AccountingDashboardPage() {
  const session = useRequireSession();
  const router = useRouter();

  const [tab, setTab] = useState<Tab>("chart");

  const [chartOfAccounts, setChartOfAccounts] = useState<ChartOfAccount[]>([]);
  const [chartLoaded, setChartLoaded] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);
  const [isSeeding, setIsSeeding] = useState(false);
  const [seedMessage, setSeedMessage] = useState<string | null>(null);

  const [journalEntries, setJournalEntries] = useState<JournalEntryWithLines[]>([]);
  const [journalLoaded, setJournalLoaded] = useState(false);
  const [journalError, setJournalError] = useState<string | null>(null);
  const [referenceType, setReferenceType] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  // Bank Reconciliation's Match step asks for a journal entry's id, but
  // nothing in this UI ever showed it - the CSV export only has the
  // reference id (e.g. the order it came from), not the entry's own id, and
  // there's no other way to read it without inspecting network requests.
  // This makes that id visible and copyable on the expanded row so Match is
  // actually completable by a normal user.
  const [copiedEntryId, setCopiedEntryId] = useState<string | null>(null);

  async function handleCopyEntryId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedEntryId(id);
      setTimeout(() => setCopiedEntryId((current) => (current === id ? null : current)), 1500);
    } catch {
      // Clipboard API can fail (permissions, non-secure context) - non-fatal,
      // the id is still shown as selectable text either way.
    }
  }

  const [isCorrectionOpen, setIsCorrectionOpen] = useState(false);
  const [correctionDescription, setCorrectionDescription] = useState("");
  const [correctionDebitCode, setCorrectionDebitCode] = useState("");
  const [correctionCreditCode, setCorrectionCreditCode] = useState("");
  const [correctionAmount, setCorrectionAmount] = useState("");
  // Period-locking build (Tier 2/3 #3): optional - a correction is often
  // dated to when the original mistake actually happened, not when it was
  // caught. Left blank means "now", exactly as before this field existed.
  const [correctionEntryDate, setCorrectionEntryDate] = useState("");
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [correctionMessage, setCorrectionMessage] = useState<string | null>(null);
  const [isSubmittingCorrection, setIsSubmittingCorrection] = useState(false);

  const [trialBalance, setTrialBalance] = useState<TrialBalanceRow[]>([]);
  const [trialLoaded, setTrialLoaded] = useState(false);
  const [trialError, setTrialError] = useState<string | null>(null);

  const loadChart = useCallback(async () => {
    try {
      setChartOfAccounts(await apiFetch<ChartOfAccount[]>("/accounting/chart-of-accounts"));
      setChartError(null);
    } catch {
      setChartError("Could not load the chart of accounts.");
    } finally {
      setChartLoaded(true);
    }
  }, []);

  const loadJournal = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (referenceType) params.set("referenceType", referenceType);
      const qs = params.toString();
      setJournalEntries(
        await apiFetch<JournalEntryWithLines[]>(`/accounting/journal-entries${qs ? `?${qs}` : ""}`),
      );
      setJournalError(null);
    } catch {
      setJournalError("Could not load journal entries.");
    } finally {
      setJournalLoaded(true);
    }
  }, [referenceType]);

  const loadTrialBalance = useCallback(async () => {
    try {
      setTrialBalance(await apiFetch<TrialBalanceRow[]>("/accounting/trial-balance"));
      setTrialError(null);
    } catch {
      setTrialError("Could not load the trial balance.");
    } finally {
      setTrialLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    (async () => {
      if (tab === "chart" && !chartLoaded) await loadChart();
      if (tab === "journal" && !journalLoaded) await loadJournal();
      if (tab === "trial" && !trialLoaded) await loadTrialBalance();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, tab]);

  useEffect(() => {
    if (!session || !journalLoaded) return;
    (async () => {
      setJournalLoaded(false);
      await loadJournal();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [referenceType]);

  async function handleSeed() {
    setIsSeeding(true);
    setSeedMessage(null);
    try {
      const result = await apiFetch<{ message: string; created: number }>(
        "/accounting/chart-of-accounts/seed",
        { method: "POST" },
      );
      setSeedMessage(result.message);
      await loadChart();
    } catch (e) {
      setSeedMessage(e instanceof ApiError ? e.message : "Could not seed the chart of accounts.");
    } finally {
      setIsSeeding(false);
    }
  }

  async function handleOpenCorrection() {
    if (!chartLoaded) await loadChart();
    setIsCorrectionOpen(true);
  }

  function resetCorrection() {
    setIsCorrectionOpen(false);
    setCorrectionDescription("");
    setCorrectionDebitCode("");
    setCorrectionCreditCode("");
    setCorrectionAmount("");
    setCorrectionEntryDate("");
    setCorrectionError(null);
  }

  async function handleSubmitCorrection(e: React.FormEvent) {
    e.preventDefault();
    setCorrectionError(null);
    const amount = Number(correctionAmount);
    if (!amount || amount <= 0) {
      setCorrectionError("Enter an amount greater than zero.");
      return;
    }
    if (!correctionDebitCode || !correctionCreditCode) {
      setCorrectionError("Choose both a debit and a credit account.");
      return;
    }
    if (correctionDebitCode === correctionCreditCode) {
      setCorrectionError("Debit and credit accounts must be different.");
      return;
    }
    if (!correctionDescription.trim()) {
      setCorrectionError("Enter a description explaining this correction.");
      return;
    }
    setIsSubmittingCorrection(true);
    try {
      await apiFetch("/accounting/journal-entries/correction", {
        method: "POST",
        body: JSON.stringify({
          description: correctionDescription.trim(),
          debitAccountCode: correctionDebitCode,
          creditAccountCode: correctionCreditCode,
          amount,
          ...(correctionEntryDate && { entryDate: correctionEntryDate }),
        }),
      });
      resetCorrection();
      setCorrectionMessage("Correcting entry posted.");
      setJournalLoaded(false);
      await loadJournal();
    } catch (e) {
      setCorrectionError(
        e instanceof ApiError ? e.message : "Could not post this correcting entry.",
      );
    } finally {
      setIsSubmittingCorrection(false);
    }
  }

  // The trial balance's totals are summed server-side from floating-point decimals and
  // can come back as e.g. 2369.2000000000003 - formatCurrency() already rounds this for
  // on-screen display, so the CSV should too rather than exporting the raw artifact.
  function roundToCents(value: number) {
    return Math.round(value * 100) / 100;
  }

  function exportChart() {
    exportToCsv(
      "chart-of-accounts",
      ["Code", "Name", "Type"],
      chartOfAccounts.map((a) => [a.code, a.name, a.type]),
    );
  }

  function exportJournal() {
    const rows: (string | number)[][] = [];
    for (const entry of journalEntries) {
      for (const line of entry.lines) {
        rows.push([
          new Date(entry.createdAt).toISOString(),
          entry.referenceType,
          entry.referenceId,
          entry.description,
          line.account.code,
          line.account.name,
          line.direction,
          Number(line.amount),
        ]);
      }
    }
    exportToCsv(
      "journal-entries",
      [
        "Date",
        "Reference Type",
        "Reference ID",
        "Description",
        "Account Code",
        "Account Name",
        "Direction",
        "Amount",
      ],
      rows,
    );
  }

  function exportTrialBalance() {
    exportToCsv(
      "trial-balance",
      ["Code", "Name", "Type", "Total Debits", "Total Credits", "Balance"],
      trialBalance.map((r) => [
        r.accountCode,
        r.accountName,
        r.accountType,
        roundToCents(r.totalDebits),
        roundToCents(r.totalCredits),
        roundToCents(r.balance),
      ]),
    );
  }

  if (!session) return null;

  if (session.user.role !== "ADMIN" && session.user.role !== "MANAGER") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-error-bg">
          <ShieldAlert className="h-7 w-7 text-error" />
        </div>
        <h1 className="text-xl font-semibold text-navy">Restricted area</h1>
        <p className="max-w-sm text-center text-sm text-muted-text">
          Only an admin or branch manager can view the accounting dashboard.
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

  // Section 6.1: soft upsell, not a silent block - the nav link stays live,
  // this is what it leads to instead of the real dashboard during a trial.
  if (isInTrial()) {
    return (
      <DashboardLayout session={session}>
        <TrialUpgradeGate
          tenantId={session.user.tenantId!}
          featureName="Accounting"
          pitch="Full double-entry bookkeeping, journal entries, trial balance, and financial statements - everything a chartered accountant would expect. Unlock it with Full Access."
        />
      </DashboardLayout>
    );
  }

  const trialTotals = trialBalance.reduce(
    (acc, r) => ({ debits: acc.debits + r.totalDebits, credits: acc.credits + r.totalCredits }),
    { debits: 0, credits: 0 },
  );

  return (
    <DashboardLayout session={session}>
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <Calculator className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Accounting</h1>
            <p className="text-sm text-muted-text">
              Chart of accounts, journal entries, and trial balance
            </p>
          </div>
        </div>

        {/* Section 3.1: Journal Entries and the Income Statement (in
            Financial Statements) are scoped to a Manager's own branch -
            everything else on this page (Chart of Accounts, Trial
            Balance, Balance Sheet, Cash Flow) stays tenant-wide, since
            those reflect the whole company's financial position. Called
            out explicitly so a Manager doesn't read the narrower views as
            missing data. */}
        {session.user.role === "MANAGER" && (
          <div className="flex items-start gap-2 rounded-lg border border-teal/30 bg-teal/5 p-3 text-sm text-dark-text">
            <Info className="h-4 w-4 shrink-0 text-teal" />
            <p>
              Journal Entries and the Income Statement below show only your branch&apos;s
              activity. Chart of Accounts, Trial Balance, Balance Sheet, and Cash Flow
              reflect the whole business.
            </p>
          </div>
        )}

        <div className="flex gap-1 border-b border-zinc-200">
          <TabButton
            active={tab === "chart"}
            onClick={() => setTab("chart")}
            icon={<BookOpen className="h-4 w-4" />}
          >
            Chart of Accounts
          </TabButton>
          <TabButton
            active={tab === "journal"}
            onClick={() => setTab("journal")}
            icon={<ScrollText className="h-4 w-4" />}
          >
            Journal Entries
          </TabButton>
          <TabButton
            active={tab === "trial"}
            onClick={() => setTab("trial")}
            icon={<Scale className="h-4 w-4" />}
          >
            Trial Balance
          </TabButton>
          <TabButton
            active={tab === "statements"}
            onClick={() => setTab("statements")}
            icon={<FileBarChart2 className="h-4 w-4" />}
          >
            Financial Statements
          </TabButton>
        </div>

        {tab === "statements" && <FinancialStatementsTab />}

        {tab === "chart" && (
          <div className="flex flex-col gap-4">
            <GuidanceBanner id="accounting.chart-of-accounts.intro" headline="What is the Chart of Accounts?">
              This is the list of accounts every sale, purchase, and payment gets sorted
              into automatically - Assets (1000s), Liabilities (2000s), Equity (3000s),
              Revenue (4000s), and Expenses (5000s). A standard set was already created for
              this business, so you shouldn&apos;t normally need to touch this list -
              it&apos;s the structure everything else on this page is built from. To see
              actual activity, check the Journal Entries and Trial Balance tabs.
            </GuidanceBanner>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {session.user.role === "ADMIN" && (
                  <button
                    onClick={handleSeed}
                    disabled={isSeeding}
                    className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RefreshCw className="h-4 w-4" />
                    {isSeeding ? "Seeding..." : "Seed defaults"}
                  </button>
                )}
              </div>
              <button
                onClick={exportChart}
                disabled={chartOfAccounts.length === 0}
                className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                Export CSV
              </button>
            </div>

            {seedMessage && (
              <p className="banner-success">
                <RefreshCw className="h-4 w-4 shrink-0" />
                {seedMessage}
              </p>
            )}
            {chartError && (
              <p className="banner-error">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {chartError}
              </p>
            )}

            <div className="card overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-navy text-xs uppercase tracking-wide text-white">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Type</th>
                  </tr>
                </thead>
                <tbody>
                  {!chartLoaded && (
                    <tr>
                      <td colSpan={3} className="px-4 py-8">
                        <Spinner label="Loading chart of accounts..." />
                      </td>
                    </tr>
                  )}
                  {chartLoaded && !chartError && chartOfAccounts.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-muted-text">
                        No chart of accounts yet.
                        {session.user.role === "ADMIN" && ' Click "Seed defaults" to create one.'}
                      </td>
                    </tr>
                  )}
                  {chartLoaded &&
                    chartOfAccounts.map((a, i) => (
                      <tr
                        key={a.id}
                        className={`border-t border-zinc-100 ${i % 2 === 1 ? "bg-light-grey/60" : "bg-white"}`}
                      >
                        <td className="px-4 py-3 font-medium text-dark-text">{a.code}</td>
                        <td className="px-4 py-3 text-dark-text">{a.name}</td>
                        <td className="px-4 py-3 text-muted-text">{a.type}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "journal" && (
          <div className="flex flex-col gap-4">
            <GuidanceBanner id="accounting.journal-entries.intro" headline="Reading a journal entry: debit and credit">
              Every entry here has one or more debit lines and one or more credit lines
              that add up to the same total - that&apos;s what keeps the books balanced. A
              simple way to think about it: a debit increases what the business owns or
              spends, a credit increases what it&apos;s owed or earns. You won&apos;t
              normally need to create these by hand - one is posted automatically every
              time a sale, return, purchase order, or payment happens. The only manual
              entry here is &ldquo;New correction entry&rdquo; (Admin only), for fixing a
              mistake elsewhere without editing the original record.
            </GuidanceBanner>
            <div className="card flex flex-wrap items-end justify-between gap-4 p-5">
              <label className="flex flex-col gap-1">
                <span className="text-sm font-medium text-dark-text">Reference type</span>
                <select
                  value={referenceType}
                  onChange={(e) => setReferenceType(e.target.value)}
                  className="input"
                >
                  {Object.keys(REFERENCE_TYPE_LABELS).map((rt) => (
                    <option key={rt || "all"} value={rt}>
                      {REFERENCE_TYPE_LABELS[rt]}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex gap-2">
                {session.user.role === "ADMIN" && (
                  <button
                    onClick={() => (isCorrectionOpen ? resetCorrection() : handleOpenCorrection())}
                    className="btn-secondary"
                  >
                    <Wrench className="h-4 w-4" />
                    New correction entry
                  </button>
                )}
                <button
                  onClick={exportJournal}
                  disabled={journalEntries.length === 0}
                  className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  Export CSV
                </button>
              </div>
            </div>

            {correctionMessage && (
              <p className="banner-success">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {correctionMessage}
              </p>
            )}

            {isCorrectionOpen && (
              <form onSubmit={handleSubmitCorrection} className="card flex flex-col gap-3 p-5">
                <p className="text-sm text-muted-text">
                  Posts a new balanced Debit/Credit entry (reference type "Manual") to fix
                  a mistake elsewhere in the records - it never edits or removes the
                  original entry.
                </p>
                <div className="grid grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-sm font-medium text-dark-text">Debit account</span>
                    <select
                      value={correctionDebitCode}
                      onChange={(e) => setCorrectionDebitCode(e.target.value)}
                      className="input"
                    >
                      <option value="">Select account...</option>
                      {chartOfAccounts.map((a) => (
                        <option key={a.code} value={a.code}>
                          {a.code} · {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-sm font-medium text-dark-text">Credit account</span>
                    <select
                      value={correctionCreditCode}
                      onChange={(e) => setCorrectionCreditCode(e.target.value)}
                      className="input"
                    >
                      <option value="">Select account...</option>
                      {chartOfAccounts.map((a) => (
                        <option key={a.code} value={a.code}>
                          {a.code} · {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-sm font-medium text-dark-text">Amount</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={correctionAmount}
                      onChange={(e) => setCorrectionAmount(e.target.value)}
                      className="input"
                    />
                  </label>
                </div>
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-dark-text">Description</span>
                  <input
                    value={correctionDescription}
                    onChange={(e) => setCorrectionDescription(e.target.value)}
                    className="input"
                    placeholder="e.g. Rent expense posted to wrong account on 8/4, moving it"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-dark-text">
                    Date this correction happened <span className="text-muted-text">(optional)</span>
                  </span>
                  <input
                    type="date"
                    value={correctionEntryDate}
                    onChange={(e) => setCorrectionEntryDate(e.target.value)}
                    className="input"
                  />
                  <span className="text-xs text-muted-text">
                    Leave blank to post as of today. Set this to backdate the correction to when the
                    original mistake actually happened - it can&apos;t be set inside a closed fiscal
                    period.
                  </span>
                </label>

                {correctionError && (
                  <p className="banner-error">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {correctionError}
                  </p>
                )}

                <div className="flex justify-end gap-2">
                  <button type="button" onClick={resetCorrection} className="btn-secondary">
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingCorrection}
                    className="btn-primary"
                  >
                    {isSubmittingCorrection ? "Posting..." : "Post correction"}
                  </button>
                </div>
              </form>
            )}

            {journalError && (
              <p className="banner-error">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {journalError}
              </p>
            )}

            <div className="card overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-navy text-xs uppercase tracking-wide text-white">
                  <tr>
                    <th className="w-8 px-4 py-3" />
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Reference</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {!journalLoaded && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8">
                        <Spinner label="Loading journal entries..." />
                      </td>
                    </tr>
                  )}
                  {journalLoaded && !journalError && journalEntries.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-muted-text">
                        No journal entries found.
                      </td>
                    </tr>
                  )}
                  {journalLoaded &&
                    journalEntries.map((entry, i) => {
                      const isOpen = expanded === entry.id;
                      const total = entry.lines
                        .filter((l) => l.direction === "DEBIT")
                        .reduce((sum, l) => sum + Number(l.amount), 0);
                      return (
                        <Fragment key={entry.id}>
                          <tr
                            onClick={() => setExpanded(isOpen ? null : entry.id)}
                            className={`cursor-pointer border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                              i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                            }`}
                          >
                            <td className="px-4 py-3 text-muted-text">
                              {isOpen ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </td>
                            <td className="px-4 py-3 text-muted-text">
                              {new Date(entry.createdAt).toLocaleString()}
                            </td>
                            <td className="px-4 py-3 text-dark-text">{entry.description}</td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <span className="badge-neutral">{entry.referenceType}</span>
                                {REFERENCE_TYPE_ROUTE[entry.referenceType] && (
                                  <Link
                                    href={REFERENCE_TYPE_ROUTE[entry.referenceType]!}
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-xs font-medium text-teal transition-colors duration-150 hover:text-teal-dark"
                                  >
                                    View source →
                                  </Link>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-medium text-navy">
                              {formatCurrency(total)}
                            </td>
                          </tr>
                          {isOpen && (
                            <tr className="border-t border-zinc-100 bg-light-grey/40">
                              <td />
                              <td colSpan={4} className="px-4 py-3">
                                <div className="flex flex-col gap-1">
                                  {entry.lines.map((line) => (
                                    <div
                                      key={line.id}
                                      className="flex items-center justify-between text-sm"
                                    >
                                      <span className="text-dark-text">
                                        {line.account.code} · {line.account.name}
                                      </span>
                                      <span
                                        className={
                                          line.direction === "DEBIT"
                                            ? "text-dark-text"
                                            : "text-muted-text"
                                        }
                                      >
                                        {line.direction === "DEBIT" ? "Dr" : "Cr"}{" "}
                                        {formatCurrency(line.amount)}
                                      </span>
                                    </div>
                                  ))}
                                  <div className="mt-2 flex items-center gap-2 border-t border-zinc-200 pt-2 text-xs text-muted-text">
                                    <span>Entry ID (for Bank Reconciliation matching):</span>
                                    <code className="rounded bg-white px-1.5 py-0.5 font-mono text-dark-text">
                                      {entry.id}
                                    </code>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleCopyEntryId(entry.id);
                                      }}
                                      className="flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors duration-150 hover:bg-white hover:text-teal"
                                    >
                                      {copiedEntryId === entry.id ? (
                                        <>
                                          <Check className="h-3.5 w-3.5" />
                                          Copied
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="h-3.5 w-3.5" />
                                          Copy
                                        </>
                                      )}
                                    </button>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "trial" && (
          <div className="flex flex-col gap-4">
            <GuidanceBanner id="accounting.trial-balance.intro" headline="How to read the Trial Balance">
              This is a live snapshot, not a report that needs generating - every sale,
              purchase, and payment already recorded updates it automatically, with no
              month-end &ldquo;closing the books&rdquo; step required. Each account shows
              its total debits, total credits, and current balance; the two columns at the
              bottom should always add up to the same total, which is the basic
              double-entry check that the books are internally consistent.
            </GuidanceBanner>
            <div className="flex justify-end">
              <button
                onClick={exportTrialBalance}
                disabled={trialBalance.length === 0}
                className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                Export CSV
              </button>
            </div>

            {trialError && (
              <p className="banner-error">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {trialError}
              </p>
            )}

            <div className="card overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-navy text-xs uppercase tracking-wide text-white">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3 text-right">Debits</th>
                    <th className="px-4 py-3 text-right">Credits</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {!trialLoaded && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8">
                        <Spinner label="Loading trial balance..." />
                      </td>
                    </tr>
                  )}
                  {trialLoaded && !trialError && trialBalance.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-text">
                        No accounts with activity yet.
                      </td>
                    </tr>
                  )}
                  {trialLoaded &&
                    trialBalance.map((r, i) => (
                      <tr
                        key={r.accountCode}
                        className={`border-t border-zinc-100 ${i % 2 === 1 ? "bg-light-grey/60" : "bg-white"}`}
                      >
                        <td className="px-4 py-3 font-medium text-dark-text">{r.accountCode}</td>
                        <td className="px-4 py-3 text-dark-text">{r.accountName}</td>
                        <td className="px-4 py-3 text-muted-text">{r.accountType}</td>
                        <td className="px-4 py-3 text-right text-dark-text">
                          {formatCurrency(r.totalDebits)}
                        </td>
                        <td className="px-4 py-3 text-right text-dark-text">
                          {formatCurrency(r.totalCredits)}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-navy">
                          {formatCurrency(r.balance)}
                        </td>
                      </tr>
                    ))}
                </tbody>
                {trialLoaded && trialBalance.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-zinc-300 bg-light-grey font-semibold">
                      <td colSpan={3} className="px-4 py-3 text-dark-text">
                        Total
                      </td>
                      <td className="px-4 py-3 text-right text-navy">
                        {formatCurrency(trialTotals.debits)}
                      </td>
                      <td className="px-4 py-3 text-right text-navy">
                        {formatCurrency(trialTotals.credits)}
                      </td>
                      <td className="px-4 py-3 text-right text-navy">
                        {formatCurrency(trialTotals.debits - trialTotals.credits)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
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
