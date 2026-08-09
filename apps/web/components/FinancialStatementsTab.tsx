"use client";

import { useCallback, useEffect, useState } from "react";
import {
  TrendingUp,
  Scale,
  Waves,
  AlertCircle,
  Download,
  Info,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/currency";
import { exportToCsv } from "@/lib/csvExport";
import type { BalanceSheet, CashFlowStatement, IncomeStatement } from "@/lib/types";
import Spinner from "@/components/Spinner";

type StatementView = "income" | "balance" | "cashflow";

function toDateInput(d: Date) {
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * UI-CRIT-02: Income Statement / Balance Sheet / Cash Flow, as a fourth tab
 * on the Accounting Dashboard. Split into its own component rather than
 * growing accounting/page.tsx further (already 750+ lines) - see
 * ui/12-forms-and-financial-tools-refactor.md's own complaint about
 * financial-tools/page.tsx for why that file shouldn't get a second one.
 */
export default function FinancialStatementsTab() {
  const [view, setView] = useState<StatementView>("income");

  const today = new Date();
  const monthAgo = new Date(today);
  monthAgo.setDate(monthAgo.getDate() - 30);
  const [fromDate, setFromDate] = useState(toDateInput(monthAgo));
  const [toDate, setToDate] = useState(toDateInput(today));
  const [asOfDate, setAsOfDate] = useState(toDateInput(today));

  const [income, setIncome] = useState<IncomeStatement | null>(null);
  const [balance, setBalance] = useState<BalanceSheet | null>(null);
  const [cashFlow, setCashFlow] = useState<CashFlowStatement | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const fromIso = new Date(`${fromDate}T00:00:00`).toISOString();
      const toIso = new Date(`${toDate}T23:59:59.999`).toISOString();
      const asOfIso = new Date(`${asOfDate}T23:59:59.999`).toISOString();

      const [incomeData, balanceData, cashFlowData] = await Promise.all([
        apiFetch<IncomeStatement>(`/accounting/income-statement?fromDate=${fromIso}&toDate=${toIso}`),
        apiFetch<BalanceSheet>(`/accounting/balance-sheet?asOfDate=${asOfIso}`),
        apiFetch<CashFlowStatement>(`/accounting/cash-flow?fromDate=${fromIso}&toDate=${toIso}`),
      ]);
      setIncome(incomeData);
      setBalance(balanceData);
      setCashFlow(cashFlowData);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load financial statements.");
    } finally {
      setIsLoading(false);
    }
  }, [fromDate, toDate, asOfDate]);

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  function exportIncome() {
    if (!income) return;
    exportToCsv(`income-statement-${fromDate}-to-${toDate}`, ["Account", "Code", "Amount"], [
      ...income.revenue.lines.map((l) => [l.name, l.code, l.amount]),
      ["Total Revenue", "", income.revenue.total],
      ["Cost of Goods Sold", "", -income.cogs],
      ["Gross Profit", "", income.grossProfit],
      ...income.expenses.lines.map((l) => [l.name, l.code, -l.amount]),
      ["Total Operating Expenses", "", -income.expenses.total],
      ["Net Profit", "", income.netProfit],
    ]);
  }

  function exportBalance() {
    if (!balance) return;
    exportToCsv(`balance-sheet-${asOfDate}`, ["Account", "Code", "Amount"], [
      ...balance.assets.lines.map((l) => [l.name, l.code, l.amount]),
      ["Total Assets", "", balance.assets.total],
      ...balance.liabilities.lines.map((l) => [l.name, l.code, l.amount]),
      ["Total Liabilities", "", balance.liabilities.total],
      ...balance.equity.lines.map((l) => [l.name, l.code, l.amount]),
      ["Total Equity", "", balance.equity.total],
      ["Total Liabilities + Equity", "", balance.totalLiabilitiesAndEquity],
    ]);
  }

  function exportCashFlow() {
    if (!cashFlow) return;
    exportToCsv(`cash-flow-${fromDate}-to-${toDate}`, ["Activity", "Amount"], [
      ["Operating activities", cashFlow.operating],
      ["Investing activities", cashFlow.investing],
      ["Financing activities", cashFlow.financing],
      ["Net change in cash", cashFlow.netChange],
      ["Beginning cash", cashFlow.beginningCash],
      ["Ending cash", cashFlow.endingCash],
    ]);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex gap-1 rounded-md border border-zinc-200 p-1">
          <ViewButton active={view === "income"} onClick={() => setView("income")} icon={<TrendingUp className="h-4 w-4" />}>
            Income Statement
          </ViewButton>
          <ViewButton active={view === "balance"} onClick={() => setView("balance")} icon={<Scale className="h-4 w-4" />}>
            Balance Sheet
          </ViewButton>
          <ViewButton active={view === "cashflow"} onClick={() => setView("cashflow")} icon={<Waves className="h-4 w-4" />}>
            Cash Flow
          </ViewButton>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          {view === "balance" ? (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-dark-text">As of</span>
              <input
                type="date"
                value={asOfDate}
                onChange={(e) => {
                  setIsLoading(true);
                  setAsOfDate(e.target.value);
                }}
                className="input"
              />
            </label>
          ) : (
            <>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-dark-text">From</span>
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
                <span className="text-xs font-medium text-dark-text">To</span>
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
            </>
          )}
          <button
            onClick={view === "income" ? exportIncome : view === "balance" ? exportBalance : exportCashFlow}
            disabled={isLoading}
            className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        </div>
      </div>

      {error && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Spinner label="Loading statement..." />
        </div>
      ) : (
        <>
          {view === "income" && income && <IncomeStatementView data={income} />}
          {view === "balance" && balance && <BalanceSheetView data={balance} />}
          {view === "cashflow" && cashFlow && <CashFlowView data={cashFlow} />}
        </>
      )}
    </div>
  );
}

function ViewButton({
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
      className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm font-medium transition-colors duration-150 ${
        active ? "bg-navy text-white" : "text-muted-text hover:bg-light-grey hover:text-navy"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

function StatementRow({ label, amount, bold, indent }: { label: string; amount: number; bold?: boolean; indent?: boolean }) {
  return (
    <div
      className={`flex items-center justify-between px-5 py-2 text-sm ${bold ? "font-semibold text-navy" : "text-dark-text"} ${indent ? "pl-8 text-muted-text" : ""}`}
    >
      <span>{label}</span>
      <span>{formatCurrency(amount)}</span>
    </div>
  );
}

function IncomeStatementView({ data }: { data: IncomeStatement }) {
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-zinc-100 bg-light-grey px-5 py-3 text-sm font-medium text-navy">
        {new Date(data.fromDate).toLocaleDateString()} — {new Date(data.toDate).toLocaleDateString()}
      </div>
      <div className="divide-y divide-zinc-50">
        <div className="pt-2">
          {data.revenue.lines.length === 0 ? (
            <StatementRow label="No revenue in this range" amount={0} indent />
          ) : (
            data.revenue.lines.map((l) => <StatementRow key={l.code} label={l.name} amount={l.amount} indent />)
          )}
          <StatementRow label="Total Revenue" amount={data.revenue.total} bold />
        </div>
        <StatementRow label="Cost of Goods Sold" amount={-data.cogs} />
        <StatementRow label="Gross Profit" amount={data.grossProfit} bold />
        <div className="pt-2">
          {data.expenses.lines.length === 0 ? (
            <StatementRow label="No operating expenses in this range" amount={0} indent />
          ) : (
            data.expenses.lines.map((l) => <StatementRow key={l.code} label={l.name} amount={-l.amount} indent />)
          )}
          <StatementRow label="Total Operating Expenses" amount={-data.expenses.total} bold />
        </div>
        <div className="border-t-2 border-zinc-300 bg-light-grey">
          <StatementRow label="Net Profit" amount={data.netProfit} bold />
        </div>
      </div>
      <p className="flex items-start gap-1.5 border-t border-zinc-100 px-5 py-3 text-xs text-muted-text">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        COGS is calculated from units sold × each product&apos;s current cost price, not a
        cost-at-sale snapshot — it will shift if cost prices are updated later.
      </p>
    </div>
  );
}

function BalanceSheetView({ data }: { data: BalanceSheet }) {
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-zinc-100 bg-light-grey px-5 py-3 text-sm font-medium text-navy">
        As of {new Date(data.asOfDate).toLocaleDateString()}
      </div>
      <div className="divide-y divide-zinc-50">
        <div className="pt-2">
          <p className="px-5 py-1 text-xs font-semibold uppercase tracking-wide text-muted-text">Assets</p>
          {data.assets.lines.length === 0 ? (
            <StatementRow label="No asset balances" amount={0} indent />
          ) : (
            data.assets.lines.map((l) => <StatementRow key={l.code} label={l.name} amount={l.amount} indent />)
          )}
          <StatementRow label="Total Assets" amount={data.assets.total} bold />
        </div>
        <div className="pt-2">
          <p className="px-5 py-1 text-xs font-semibold uppercase tracking-wide text-muted-text">Liabilities</p>
          {data.liabilities.lines.length === 0 ? (
            <StatementRow label="No liability balances" amount={0} indent />
          ) : (
            data.liabilities.lines.map((l) => <StatementRow key={l.code} label={l.name} amount={l.amount} indent />)
          )}
          <StatementRow label="Total Liabilities" amount={data.liabilities.total} bold />
        </div>
        <div className="pt-2">
          <p className="px-5 py-1 text-xs font-semibold uppercase tracking-wide text-muted-text">Equity</p>
          {data.equity.lines.map((l) => (
            <StatementRow key={l.code} label={l.name} amount={l.amount} indent />
          ))}
          <StatementRow label="Total Equity" amount={data.equity.total} bold />
        </div>
        <div className="border-t-2 border-zinc-300 bg-light-grey">
          <StatementRow label="Total Liabilities + Equity" amount={data.totalLiabilitiesAndEquity} bold />
        </div>
      </div>
      <p className="flex items-start gap-1.5 border-t border-zinc-100 px-5 py-3 text-xs text-muted-text">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        &quot;Retained Earnings (computed)&quot; under Equity is cumulative net profit since
        the first recorded transaction — this system doesn&apos;t run a formal period-close,
        so it&apos;s calculated live rather than posted as its own journal entry.
      </p>
    </div>
  );
}

function CashFlowView({ data }: { data: CashFlowStatement }) {
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-zinc-100 bg-light-grey px-5 py-3 text-sm font-medium text-navy">
        {new Date(data.fromDate).toLocaleDateString()} — {new Date(data.toDate).toLocaleDateString()}
      </div>
      <div className="divide-y divide-zinc-50 pt-2">
        <StatementRow label="Operating activities" amount={data.operating} />
        <StatementRow label="Investing activities" amount={data.investing} />
        <StatementRow label="Financing activities" amount={data.financing} />
        <div className="border-t-2 border-zinc-300 bg-light-grey">
          <StatementRow label="Net change in cash" amount={data.netChange} bold />
        </div>
        <StatementRow label="Beginning cash" amount={data.beginningCash} />
        <StatementRow label="Ending cash" amount={data.endingCash} bold />
      </div>
      <p className="flex items-start gap-1.5 border-t border-zinc-100 px-5 py-3 text-xs text-muted-text">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Categorized by each transaction&apos;s source (order, purchase order, depreciation,
        etc.), not a formal indirect-method statement — this system doesn&apos;t tag journal
        entries as operating/investing/financing. Financing is always $0 today: nothing here
        yet models a loan or owner capital movement.
      </p>
    </div>
  );
}
