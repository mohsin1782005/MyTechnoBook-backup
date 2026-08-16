"use client";

// Opening balances build: "a business migrating from Gofrugal/NetTrade has
// real existing AR/AP/bank/inventory balances on day one, and there's no
// supported way to enter them" - this is that setup screen, a tab on
// Financial Tools (same low-frequency-housekeeping home as Tax Rates/Tax
// Report). Not strictly one-time - the same form can be used again later to
// add a balance for one more account/customer/supplier discovered after
// the initial setup, each submission posts its own independently-balanced
// journal entry.
import { Fragment, useCallback, useEffect, useState } from "react";
import { PlusCircle, Trash2, AlertCircle, CheckCircle2, ChevronDown, ChevronRight, History } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/currency";
import type { ChartOfAccount, Customer, Supplier, JournalEntryWithLines } from "@/lib/types";
import Spinner from "@/components/Spinner";
import GuidanceBanner from "@/components/GuidanceBanner";
import CustomerSelect from "@/components/CustomerSelect";
import SupplierSelect from "@/components/SupplierSelect";

// 1020/2000 are set via the dedicated Customer/Supplier sections below, not
// as a direct line here (the backend rejects them there anyway) - 3100 is
// the plug account itself, never entered directly.
const EXCLUDED_CODES = new Set(["1020", "2000", "3100"]);

// Tier 4 #4: the account code the seeded Chart of Accounts uses for
// Inventory - same hardcoded-account-code convention already used
// throughout the backend (e.g. suppliers.service.ts's '1030' in
// writePurchase). This is the one line here that has real underlying data
// to check itself against (imported products + their branch stock).
const INVENTORY_ACCOUNT_CODE = "1030";

interface ComputedInventory {
  computedValue: number;
  productCount: number;
  totalQuantity: number;
}

// Advisory only, not a hard rule - a business's real inventory value can
// legitimately differ from what CSV-imported cost data implies (a product
// never priced from a PO receipt still sits at $0 cost, See CLAUDE.md's own
// "products imported via CSV never get costPrice set" note) - this just
// flags a difference worth double-checking, it never blocks submission.
function inventoryMismatchWarning(entered: number, computed: ComputedInventory | null): string | null {
  if (!computed || !entered) return null;
  if (computed.computedValue === 0) {
    return `The system has no cost data to check this against - imported products currently show $0 cost price (CSV import doesn't set one unless a cost column was included), or no stock has been recorded at any branch yet. Double-check this figure carefully; it can't be verified automatically.`;
  }
  const relativeDiff = Math.abs(entered - computed.computedValue) / computed.computedValue;
  if (relativeDiff > 0.1) {
    return `This differs from the system's computed value of ${formatCurrency(
      computed.computedValue,
    )} by more than 10% (computed from ${computed.productCount} product${
      computed.productCount === 1 ? "" : "s"
    } with stock across all branches, ${computed.totalQuantity} unit${
      computed.totalQuantity === 1 ? "" : "s"
    } total) - double check this is correct before posting.`;
  }
  return null;
}

function todayInput() {
  const d = new Date();
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60 * 1000).toISOString().slice(0, 10);
}

interface AccountLine {
  key: number;
  accountCode: string;
  amount: string;
}
interface CustomerLine {
  key: number;
  customer: Customer | null;
  amount: string;
}
interface SupplierLine {
  key: number;
  supplier: Supplier | null;
  amount: string;
}

let keyCounter = 0;
function nextKey() {
  keyCounter += 1;
  return keyCounter;
}

export default function OpeningBalancesTab({ accounts }: { accounts: ChartOfAccount[] }) {
  const selectableAccounts = accounts.filter((a) => !EXCLUDED_CODES.has(a.code));

  const [asOfDate, setAsOfDate] = useState(todayInput());
  const [accountLines, setAccountLines] = useState<AccountLine[]>([]);
  const [customerLines, setCustomerLines] = useState<CustomerLine[]>([]);
  const [supplierLines, setSupplierLines] = useState<SupplierLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [history, setHistory] = useState<JournalEntryWithLines[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Tier 4 #4: fetched once, alongside history - cheap (one aggregate
  // query), and the Inventory line's row can reference it immediately
  // rather than firing a fresh request every time that account is picked.
  const [computedInventory, setComputedInventory] = useState<ComputedInventory | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      setHistory(await apiFetch<JournalEntryWithLines[]>("/opening-balances"));
      setHistoryError(null);
    } catch {
      setHistoryError("Could not load opening-balance history.");
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      await loadHistory();
      try {
        setComputedInventory(
          await apiFetch<ComputedInventory>("/opening-balances/computed-inventory-value"),
        );
      } catch {
        // Non-fatal: the Inventory line just won't show a computed comparison.
      }
    })();
  }, [loadHistory]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const lines = accountLines
      .filter((l) => l.accountCode && l.amount)
      .map((l) => ({ accountCode: l.accountCode, amount: Number(l.amount) }));
    const customerBalances = customerLines
      .filter((l) => l.customer && l.amount)
      .map((l) => ({ customerId: l.customer!.id, amount: Number(l.amount) }));
    const supplierBalances = supplierLines
      .filter((l) => l.supplier && l.amount)
      .map((l) => ({ supplierId: l.supplier!.id, amount: Number(l.amount) }));

    if (lines.length === 0 && customerBalances.length === 0 && supplierBalances.length === 0) {
      setError("Enter at least one account, customer, or supplier balance.");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiFetch("/opening-balances", {
        method: "POST",
        body: JSON.stringify({ asOfDate, lines, customerBalances, supplierBalances }),
      });
      setSuccessMessage("Opening balances posted.");
      setAccountLines([]);
      setCustomerLines([]);
      setSupplierLines([]);
      await loadHistory();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not post opening balances.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <GuidanceBanner id="financial-tools.opening-balances.intro" headline="What are opening balances?">
        Use this once when setting up (or whenever migrating from another system) to enter
        balances that already existed before this system started tracking them - cash on
        hand, a bank balance, inventory value, or what specific customers/suppliers already
        owed. Each submission posts one balanced journal entry against{" "}
        <strong>Opening Balance Equity</strong> - the standard account for exactly this
        purpose - so the books stay in balance from day one. You can come back and use this
        again later if you discover a balance you missed.
      </GuidanceBanner>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <div className="card flex flex-col gap-2 p-5">
          <label className="flex max-w-xs flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">As of date</span>
            <input
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              className="input"
            />
            <span className="text-xs text-muted-text">
              This backdates the journal entry (and any customer/supplier balances below) to this
              date, not just the day you enter it - it can&apos;t be set inside a closed fiscal
              period, or before a customer/supplier&apos;s existing ledger history.
            </span>
          </label>
        </div>

        {/* Direct account balances */}
        <div className="card flex flex-col gap-3 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-navy">Account balances</h3>
            <button
              type="button"
              onClick={() => setAccountLines((prev) => [...prev, { key: nextKey(), accountCode: "", amount: "" }])}
              className="btn-secondary text-sm"
            >
              <PlusCircle className="h-4 w-4" />
              Add account
            </button>
          </div>
          {accountLines.length === 0 && (
            <p className="text-sm text-muted-text">e.g. Cash, Bank, Inventory - whatever this account&apos;s balance was as of the date above.</p>
          )}
          {accountLines.map((line) => {
            const isInventoryLine = line.accountCode === INVENTORY_ACCOUNT_CODE;
            const enteredAmount = Number(line.amount) || 0;
            const mismatchWarning = isInventoryLine
              ? inventoryMismatchWarning(enteredAmount, computedInventory)
              : null;
            return (
              <div key={line.key} className="flex flex-col gap-1.5">
                <div className="flex items-end gap-2">
                  <label className="flex flex-1 flex-col gap-1">
                    <span className="text-xs text-muted-text">Account</span>
                    <select
                      value={line.accountCode}
                      onChange={(e) =>
                        setAccountLines((prev) =>
                          prev.map((l) => (l.key === line.key ? { ...l, accountCode: e.target.value } : l)),
                        )
                      }
                      className="input"
                    >
                      <option value="">Select an account...</option>
                      {selectableAccounts.map((a) => (
                        <option key={a.code} value={a.code}>
                          {a.code} · {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex w-40 flex-col gap-1">
                    <span className="text-xs text-muted-text">Balance</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={line.amount}
                      onChange={(e) =>
                        setAccountLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, amount: e.target.value } : l)))
                      }
                      className="input"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setAccountLines((prev) => prev.filter((l) => l.key !== line.key))}
                    className="flex h-9 w-9 items-center justify-center rounded-md text-error transition-colors duration-150 hover:bg-error-bg"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                {isInventoryLine && computedInventory && (
                  <p className="pl-1 text-xs text-muted-text">
                    System-computed value from imported stock:{" "}
                    <strong className="text-dark-text">{formatCurrency(computedInventory.computedValue)}</strong>{" "}
                    ({computedInventory.productCount} product{computedInventory.productCount === 1 ? "" : "s"},{" "}
                    {computedInventory.totalQuantity} unit{computedInventory.totalQuantity === 1 ? "" : "s"} across all branches)
                  </p>
                )}
                {mismatchWarning && (
                  <p className="banner-warning">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {mismatchWarning}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Customer opening balances -> Accounts Receivable */}
        <div className="card flex flex-col gap-3 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-navy">Customer balances (what they already owed)</h3>
            <button
              type="button"
              onClick={() => setCustomerLines((prev) => [...prev, { key: nextKey(), customer: null, amount: "" }])}
              className="btn-secondary text-sm"
            >
              <PlusCircle className="h-4 w-4" />
              Add customer
            </button>
          </div>
          {customerLines.map((line) => (
            <div key={line.key} className="flex items-end gap-2">
              <div className="flex-1">
                <span className="text-xs text-muted-text">Customer</span>
                <CustomerSelect
                  selected={line.customer}
                  onSelect={(customer) =>
                    setCustomerLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, customer } : l)))
                  }
                />
              </div>
              <label className="flex w-40 flex-col gap-1">
                <span className="text-xs text-muted-text">Owed</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={line.amount}
                  onChange={(e) =>
                    setCustomerLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, amount: e.target.value } : l)))
                  }
                  className="input"
                />
              </label>
              <button
                type="button"
                onClick={() => setCustomerLines((prev) => prev.filter((l) => l.key !== line.key))}
                className="flex h-9 w-9 items-center justify-center rounded-md text-error transition-colors duration-150 hover:bg-error-bg"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>

        {/* Supplier opening balances -> Accounts Payable */}
        <div className="card flex flex-col gap-3 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-navy">Supplier balances (what you already owed them)</h3>
            <button
              type="button"
              onClick={() => setSupplierLines((prev) => [...prev, { key: nextKey(), supplier: null, amount: "" }])}
              className="btn-secondary text-sm"
            >
              <PlusCircle className="h-4 w-4" />
              Add supplier
            </button>
          </div>
          {supplierLines.map((line) => (
            <div key={line.key} className="flex items-end gap-2">
              <div className="flex-1">
                <span className="text-xs text-muted-text">Supplier</span>
                <SupplierSelect
                  selected={line.supplier}
                  onSelect={(supplier) =>
                    setSupplierLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, supplier } : l)))
                  }
                />
              </div>
              <label className="flex w-40 flex-col gap-1">
                <span className="text-xs text-muted-text">Owed</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={line.amount}
                  onChange={(e) =>
                    setSupplierLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, amount: e.target.value } : l)))
                  }
                  className="input"
                />
              </label>
              <button
                type="button"
                onClick={() => setSupplierLines((prev) => prev.filter((l) => l.key !== line.key))}
                className="flex h-9 w-9 items-center justify-center rounded-md text-error transition-colors duration-150 hover:bg-error-bg"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>

        {error && (
          <p className="banner-error">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </p>
        )}
        {successMessage && (
          <p className="banner-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {successMessage}
          </p>
        )}

        <div className="flex justify-end">
          <button type="submit" disabled={isSubmitting} className="btn-primary">
            {isSubmitting ? "Posting..." : "Post opening balances"}
          </button>
        </div>
      </form>

      {/* History */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-navy">
          <History className="h-4 w-4 text-teal" />
          Opening-balance history
        </div>
        {historyError && (
          <p className="banner-error">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {historyError}
          </p>
        )}
        <div className="card overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-navy text-xs uppercase tracking-wide text-white">
              <tr>
                <th className="w-8 px-4 py-3" />
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {isLoadingHistory && (
                <tr>
                  <td colSpan={4} className="px-4 py-8">
                    <Spinner label="Loading history..." />
                  </td>
                </tr>
              )}
              {!isLoadingHistory && !historyError && history.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-muted-text">
                    No opening balances posted yet.
                  </td>
                </tr>
              )}
              {!isLoadingHistory &&
                history.map((entry, i) => {
                  const isOpen = expandedId === entry.id;
                  const total = entry.lines
                    .filter((l) => l.direction === "DEBIT")
                    .reduce((sum, l) => sum + Number(l.amount), 0);
                  return (
                    <Fragment key={entry.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : entry.id)}
                        className={`cursor-pointer border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                          i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                        }`}
                      >
                        <td className="px-4 py-3 text-muted-text">
                          {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </td>
                        <td className="px-4 py-3 text-muted-text">{new Date(entry.createdAt).toLocaleString()}</td>
                        <td className="px-4 py-3 text-dark-text">{entry.description}</td>
                        <td className="px-4 py-3 text-right font-medium text-navy">{formatCurrency(total)}</td>
                      </tr>
                      {isOpen && (
                        <tr className="border-t border-zinc-100 bg-light-grey/40">
                          <td />
                          <td colSpan={3} className="px-4 py-3">
                            <div className="flex flex-col gap-1">
                              {entry.lines.map((line) => (
                                <div key={line.id} className="flex items-center justify-between text-sm">
                                  <span className="text-dark-text">
                                    {line.account.code} · {line.account.name}
                                  </span>
                                  <span className={line.direction === "DEBIT" ? "text-dark-text" : "text-muted-text"}>
                                    {line.direction === "DEBIT" ? "Dr" : "Cr"} {formatCurrency(line.amount)}
                                  </span>
                                </div>
                              ))}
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
    </div>
  );
}
