"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  User,
  ArrowLeft,
  AlertCircle,
  Wallet,
  Star,
  Gift,
  Plus,
  Minus,
  Pencil,
  Wrench,
  Printer,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/currency";
import { isFeatureEnabled } from "@/lib/features";
import { recordRecentlyViewed } from "@/lib/recentlyViewed";
import type {
  CustomerDetail,
  CustomerLedgerEntry,
  GiftCard,
  LoyaltyAccount,
  LoyaltyTransaction,
  RealPaymentMethod,
} from "@/lib/types";
import Spinner from "@/components/Spinner";
import DashboardLayout from "@/components/DashboardLayout";

type Tab = "ledger" | "loyalty" | "giftcards";

export default function CustomerDetailClient({ customerId }: { customerId: string }) {
  const session = useRequireSession();
  const router = useRouter();

  const [tab, setTab] = useState<Tab>("ledger");

  const [customer, setCustomer] = useState<CustomerDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [ledger, setLedger] = useState<CustomerLedgerEntry[]>([]);
  const [ledgerLoaded, setLedgerLoaded] = useState(false);

  const [loyalty, setLoyalty] = useState<LoyaltyAccount | null>(null);
  const [loyaltyHistory, setLoyaltyHistory] = useState<LoyaltyTransaction[]>([]);
  const [loyaltyLoaded, setLoyaltyLoaded] = useState(false);

  const [giftCards, setGiftCards] = useState<GiftCard[]>([]);
  const [giftCardsLoaded, setGiftCardsLoaded] = useState(false);

  async function loadCustomer() {
    try {
      const data = await apiFetch<CustomerDetail>(`/customers/${customerId}`);
      setCustomer(data);
      recordRecentlyViewed({
        type: "customer",
        id: data.id,
        label: data.name,
        href: `/customers/${data.id}`,
      });
      setLoadError(null);
    } catch {
      setLoadError("Could not load this customer.");
    } finally {
      setIsLoading(false);
    }
  }

  async function loadLedger() {
    try {
      setLedger(await apiFetch<CustomerLedgerEntry[]>(`/customers/${customerId}/ledger`));
    } catch {
      // Handled by the empty state - the header load error already covers hard failures.
    } finally {
      setLedgerLoaded(true);
    }
  }

  async function loadLoyalty() {
    try {
      const account = await apiFetch<LoyaltyAccount>(`/loyalty/accounts/${customerId}`);
      setLoyalty(account);
      setLoyaltyHistory(
        await apiFetch<LoyaltyTransaction[]>(`/loyalty/accounts/${customerId}/history`),
      );
    } catch {
      // No account yet - earning points will create one. Not an error state.
      setLoyalty(null);
      setLoyaltyHistory([]);
    } finally {
      setLoyaltyLoaded(true);
    }
  }

  async function loadGiftCards() {
    try {
      setGiftCards(await apiFetch<GiftCard[]>(`/gift-cards?customerId=${customerId}`));
    } catch {
      // Non-fatal - the tab just shows nothing.
    } finally {
      setGiftCardsLoaded(true);
    }
  }

  useEffect(() => {
    if (!session) return;
    (async () => {
      await loadCustomer();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, customerId]);

  useEffect(() => {
    if (!session) return;
    (async () => {
      if (tab === "ledger" && !ledgerLoaded) await loadLedger();
      if (tab === "loyalty" && !loyaltyLoaded) await loadLoyalty();
      if (tab === "giftcards" && !giftCardsLoaded) await loadGiftCards();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, tab]);

  if (!session) return null;

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center py-20">
        <Spinner label="Loading customer..." />
      </div>
    );
  }

  if (loadError || !customer) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-8">
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {loadError ?? "Customer not found."}
        </p>
        <button onClick={() => router.push("/customers")} className="btn-secondary self-start">
          <ArrowLeft className="h-4 w-4" />
          Back to customers
        </button>
      </div>
    );
  }

  const balance = Number(customer.currentBalance);
  const creditLimit = Number(customer.creditLimit);
  const availableCredit = Math.max(0, creditLimit - Math.max(0, balance));

  return (
    <DashboardLayout session={session}>
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
      <button
        onClick={() => router.push("/customers")}
        className="flex items-center gap-1.5 self-start text-sm text-muted-text transition-colors duration-150 hover:text-teal"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Customers
      </button>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <User className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">{customer.name}</h1>
            <p className="text-sm text-muted-text">
              {customer.phone || "No phone"}
              {customer.idNumber && ` · ${customer.idNumber}`}
              {customer.address && ` · ${customer.address}`}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <SummaryCard
          label="Current balance"
          value={formatCurrency(Math.max(0, balance))}
          tone={balance > 0 ? "warning" : "success"}
        />
        <SummaryCard label="Credit limit" value={formatCurrency(creditLimit)} />
        <SummaryCard label="Available credit" value={formatCurrency(availableCredit)} />
      </div>

      <div className="flex gap-1 border-b border-zinc-200">
        <TabButton active={tab === "ledger"} onClick={() => setTab("ledger")} icon={<Wallet className="h-4 w-4" />}>
          Ledger
        </TabButton>
        {isFeatureEnabled("loyalty") && (
          <TabButton active={tab === "loyalty"} onClick={() => setTab("loyalty")} icon={<Star className="h-4 w-4" />}>
            Loyalty
          </TabButton>
        )}
        {isFeatureEnabled("giftCards") && (
          <TabButton
            active={tab === "giftcards"}
            onClick={() => setTab("giftcards")}
            icon={<Gift className="h-4 w-4" />}
          >
            Gift cards
          </TabButton>
        )}
      </div>

      {tab === "ledger" && (
        <LedgerTab
          customerId={customerId}
          customerName={customer?.name ?? "Customer"}
          creditLimit={creditLimit}
          canEditCreditLimit={session.user.role === "ADMIN" || session.user.role === "MANAGER"}
          canCorrect={session.user.role === "ADMIN" || session.user.role === "MANAGER"}
          entries={ledger}
          isLoaded={ledgerLoaded}
          onChanged={async () => {
            await Promise.all([loadCustomer(), loadLedger()]);
          }}
        />
      )}
      {tab === "loyalty" && (
        <LoyaltyTab
          customerId={customerId}
          account={loyalty}
          history={loyaltyHistory}
          isLoaded={loyaltyLoaded}
          onChanged={async () => {
            setLoyaltyLoaded(false);
            await loadLoyalty();
          }}
        />
      )}
      {tab === "giftcards" && <GiftCardsTab giftCards={giftCards} isLoaded={giftCardsLoaded} />}
    </div>
    </DashboardLayout>
  );
}

function SummaryCard({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: "neutral" | "warning" | "success";
}) {
  const toneClass =
    tone === "warning" ? "text-warning" : tone === "success" ? "text-success" : "text-navy";
  return (
    <div className="card p-5">
      <p className="text-sm text-muted-text">{label}</p>
      <p className={`text-2xl font-bold ${toneClass}`}>{value}</p>
    </div>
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

function LedgerTab({
  customerId,
  customerName,
  creditLimit,
  canEditCreditLimit,
  canCorrect,
  entries,
  isLoaded,
  onChanged,
}: {
  customerId: string;
  customerName: string;
  creditLimit: number;
  canEditCreditLimit: boolean;
  canCorrect: boolean;
  entries: CustomerLedgerEntry[];
  isLoaded: boolean;
  onChanged: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"none" | "charge" | "payment" | "creditLimit" | "correction">(
    "none",
  );
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<RealPaymentMethod>("CASH");
  const [correctionDirection, setCorrectionDirection] = useState<"DEBIT" | "CREDIT">("DEBIT");
  const [creditLimitInput, setCreditLimitInput] = useState(String(creditLimit));
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function reset() {
    setMode("none");
    setAmount("");
    setNote("");
    setCorrectionDirection("DEBIT");
    setCreditLimitInput(String(creditLimit));
    setError(null);
  }

  async function handleUpdateCreditLimit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const value = Number(creditLimitInput);
    if (!(value >= 0)) {
      setError("Enter a credit limit of zero or more.");
      return;
    }
    setIsSubmitting(true);
    try {
      await apiFetch(`/customers/${customerId}`, {
        method: "PATCH",
        body: JSON.stringify({ creditLimit: value }),
      });
      reset();
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not update the credit limit.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const value = Number(amount);
    if (!value || value <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    // Unlike a charge/payment, a correction's note isn't optional - it's the whole
    // point of the entry (explaining what was mistyped and why this fixes it), so it's
    // enforced here rather than relying on the backend's 400 for feedback.
    if (mode === "correction" && !note.trim()) {
      setError("Enter a note explaining what this correction fixes.");
      return;
    }
    setIsSubmitting(true);
    try {
      if (mode === "charge") {
        await apiFetch(`/customers/${customerId}/ledger/credit-sale`, {
          method: "POST",
          body: JSON.stringify({ amount: value, ...(note.trim() && { note: note.trim() }) }),
        });
      } else if (mode === "payment") {
        await apiFetch(`/customers/${customerId}/ledger/payment`, {
          method: "POST",
          body: JSON.stringify({
            amount: value,
            paymentMethod,
            ...(note.trim() && { note: note.trim() }),
          }),
        });
      } else if (mode === "correction") {
        await apiFetch(`/customers/${customerId}/ledger/correction`, {
          method: "POST",
          body: JSON.stringify({
            amount: value,
            direction: correctionDirection,
            note: note.trim(),
          }),
        });
      }
      reset();
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not record this.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setMode(mode === "charge" ? "none" : "charge")}
          className="btn-secondary"
        >
          <Plus className="h-4 w-4" />
          Record credit charge
        </button>
        <button
          onClick={() => setMode(mode === "payment" ? "none" : "payment")}
          className="btn-secondary"
        >
          <Minus className="h-4 w-4" />
          Record payment
        </button>
        {canEditCreditLimit && (
          <button
            onClick={() => setMode(mode === "creditLimit" ? "none" : "creditLimit")}
            className="btn-secondary"
          >
            <Pencil className="h-4 w-4" />
            Edit credit limit
          </button>
        )}
        {canCorrect && (
          <button
            onClick={() => setMode(mode === "correction" ? "none" : "correction")}
            className="btn-secondary"
          >
            <Wrench className="h-4 w-4" />
            Add correction
          </button>
        )}
        {/* UI-CRIT-04: print-only, see globals.css's .printable-doc rule. */}
        <button onClick={() => window.print()} className="btn-secondary ml-auto">
          <Printer className="h-4 w-4" />
          Print statement
        </button>
      </div>

      <div className="printable-doc" style={{ display: "none" }}>
        <p className="doc-title">Customer Statement</p>
        <p className="doc-subtitle">
          {customerName} · as of {new Date().toLocaleDateString()}
        </p>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Direction</th>
              <th>Note</th>
              <th>Amount</th>
              <th>Balance</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td>{new Date(entry.createdAt).toLocaleDateString()}</td>
                <td>{entry.direction}</td>
                <td>{entry.note ?? "—"}</td>
                <td>{formatCurrency(entry.amount)}</td>
                <td>{formatCurrency(entry.runningBalance)}</td>
              </tr>
            ))}
            <tr className="doc-total-row">
              <td colSpan={4}>Current balance</td>
              <td>{formatCurrency(entries[0]?.runningBalance ?? 0)}</td>
            </tr>
          </tbody>
        </table>
        <p className="doc-footer">Credit limit: {formatCurrency(creditLimit)}</p>
      </div>

      {mode === "creditLimit" && (
        <form onSubmit={handleUpdateCreditLimit} className="card flex flex-col gap-3 p-5">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Credit limit</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={creditLimitInput}
              onChange={(e) => setCreditLimitInput(e.target.value)}
              className="input w-48"
              autoFocus
            />
          </label>

          {error && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={reset} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={isSubmitting} className="btn-primary">
              {isSubmitting ? "Saving..." : "Save credit limit"}
            </button>
          </div>
        </form>
      )}

      {(mode === "charge" || mode === "payment") && (
        <form onSubmit={handleSubmit} className="card flex flex-col gap-3 p-5">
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
                autoFocus
              />
            </label>
            {mode === "payment" && (
              <label className="flex flex-col gap-1">
                <span className="text-sm font-medium text-dark-text">Payment method</span>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as RealPaymentMethod)}
                  className="input"
                >
                  <option value="CASH">Cash</option>
                  <option value="BANK">Bank Account</option>
                </select>
              </label>
            )}
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Note (optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} className="input" />
          </label>

          {error && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={reset} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={isSubmitting} className="btn-primary">
              {isSubmitting ? "Saving..." : mode === "charge" ? "Record charge" : "Record payment"}
            </button>
          </div>
        </form>
      )}

      {mode === "correction" && (
        <form onSubmit={handleSubmit} className="card flex flex-col gap-3 p-5">
          <p className="text-sm text-muted-text">
            For fixing a mistyped entry. This never edits or removes the original entry -
            it adds an offsetting one, same as every other ledger entry here.
          </p>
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
                autoFocus
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-dark-text">Direction</span>
              <select
                value={correctionDirection}
                onChange={(e) => setCorrectionDirection(e.target.value as "DEBIT" | "CREDIT")}
                className="input"
              >
                <option value="DEBIT">Increase balance (customer owes more)</option>
                <option value="CREDIT">Decrease balance (customer owes less)</option>
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">
              Note - what this corrects
            </span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="input"
              placeholder="e.g. Charge on 8/4 was entered as $50, should have been $150"
            />
          </label>

          {error && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={reset} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={isSubmitting} className="btn-primary">
              {isSubmitting ? "Saving..." : "Record correction"}
            </button>
          </div>
        </form>
      )}

      <div className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-navy text-xs uppercase tracking-wide text-white">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Note</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3 text-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            {!isLoaded && (
              <tr>
                <td colSpan={5} className="px-4 py-8">
                  <Spinner label="Loading ledger..." />
                </td>
              </tr>
            )}
            {isLoaded && entries.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted-text">
                  No ledger entries yet.
                </td>
              </tr>
            )}
            {isLoaded &&
              entries.map((entry, i) => {
                // No dedicated schema field for "this is a correction" - the backend
                // marks it with a "Correction: " note prefix, stripped back off here for
                // display so the note column doesn't show the same word twice.
                const isCorrection = entry.note?.startsWith("Correction: ") ?? false;
                const displayNote = isCorrection
                  ? entry.note!.slice("Correction: ".length)
                  : entry.note;
                return (
                <tr
                  key={entry.id}
                  className={`border-t border-zinc-100 ${i % 2 === 1 ? "bg-light-grey/60" : "bg-white"}`}
                >
                  <td className="px-4 py-3 text-muted-text">
                    {new Date(entry.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        isCorrection
                          ? "badge-neutral"
                          : entry.direction === "DEBIT"
                            ? "badge-warning"
                            : "badge-success"
                      }
                    >
                      {isCorrection
                        ? "Correction"
                        : entry.direction === "DEBIT"
                          ? "Charge"
                          : "Payment"}
                      {entry.paymentMethod ? ` · ${entry.paymentMethod}` : ""}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-text">
                    {displayNote || (entry.order ? `Order #${entry.order.id.slice(0, 8)}` : "—")}
                  </td>
                  <td className="px-4 py-3 text-right text-dark-text">
                    {entry.direction === "DEBIT" ? "+" : "-"}
                    {formatCurrency(entry.amount)}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-navy">
                    {formatCurrency(entry.runningBalance)}
                  </td>
                </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LoyaltyTab({
  customerId,
  account,
  history,
  isLoaded,
  onChanged,
}: {
  customerId: string;
  account: LoyaltyAccount | null;
  history: LoyaltyTransaction[];
  isLoaded: boolean;
  onChanged: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"none" | "earn" | "redeem">("none");
  const [points, setPoints] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function reset() {
    setMode("none");
    setPoints("");
    setReason("");
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const value = Number(points);
    if (!value || value <= 0) {
      setError("Enter a number of points greater than zero.");
      return;
    }
    if (!reason.trim()) {
      setError("A reason is required.");
      return;
    }
    setIsSubmitting(true);
    try {
      await apiFetch(`/loyalty/accounts/${customerId}/${mode}`, {
        method: "POST",
        body: JSON.stringify({ points: value, reason: reason.trim() }),
      });
      reset();
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not record this.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!isLoaded) {
    return (
      <div className="flex items-center justify-center py-12">
        <Spinner label="Loading loyalty account..." />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="card flex items-center justify-between p-5">
        <div>
          <p className="text-sm text-muted-text">Points balance</p>
          <p className="text-2xl font-bold text-navy">{account?.pointsBalance ?? 0}</p>
        </div>
        {!account && (
          <p className="max-w-xs text-right text-sm text-muted-text">
            No loyalty account yet — earning points creates one automatically.
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setMode(mode === "earn" ? "none" : "earn")}
          className="btn-secondary"
        >
          <Plus className="h-4 w-4" />
          Earn points
        </button>
        {account && account.pointsBalance > 0 && (
          <button
            onClick={() => setMode(mode === "redeem" ? "none" : "redeem")}
            className="btn-secondary"
          >
            <Minus className="h-4 w-4" />
            Redeem points
          </button>
        )}
      </div>

      {mode !== "none" && (
        <form onSubmit={handleSubmit} className="card flex flex-col gap-3 p-5">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-dark-text">Points</span>
              <input
                type="number"
                min={1}
                value={points}
                onChange={(e) => setPoints(e.target.value)}
                className="input"
                autoFocus
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-dark-text">Reason</span>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="input"
                placeholder="e.g. Birthday bonus"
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
            <button type="button" onClick={reset} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={isSubmitting} className="btn-primary">
              {isSubmitting ? "Saving..." : mode === "earn" ? "Earn points" : "Redeem points"}
            </button>
          </div>
        </form>
      )}

      <div className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-navy text-xs uppercase tracking-wide text-white">
            <tr>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Reason</th>
              <th className="px-4 py-3 text-right">Points</th>
            </tr>
          </thead>
          <tbody>
            {history.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-8 text-center text-muted-text">
                  No loyalty activity yet.
                </td>
              </tr>
            )}
            {history.map((h, i) => (
              <tr
                key={h.id}
                className={`border-t border-zinc-100 ${i % 2 === 1 ? "bg-light-grey/60" : "bg-white"}`}
              >
                <td className="px-4 py-3 text-muted-text">
                  {new Date(h.createdAt).toLocaleString()}
                </td>
                <td className="px-4 py-3 text-dark-text">{h.reason}</td>
                <td
                  className={`px-4 py-3 text-right font-medium ${h.points >= 0 ? "text-success" : "text-error"}`}
                >
                  {h.points >= 0 ? "+" : ""}
                  {h.points}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function GiftCardsTab({ giftCards, isLoaded }: { giftCards: GiftCard[]; isLoaded: boolean }) {
  if (!isLoaded) {
    return (
      <div className="flex items-center justify-center py-12">
        <Spinner label="Loading gift cards..." />
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      {giftCards.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-5 py-10 text-center text-sm text-muted-text">
          <Gift className="h-6 w-6" />
          No gift cards linked to this customer.
        </div>
      ) : (
        giftCards.map((gc, i) => (
          <div
            key={gc.id}
            className={`flex items-center justify-between px-5 py-3 ${i % 2 === 1 ? "bg-light-grey/40" : "bg-white"}`}
          >
            <div>
              <p className="font-medium text-dark-text">{gc.code}</p>
              {gc.expiryDate && (
                <p className="text-xs text-muted-text">
                  Expires {new Date(gc.expiryDate).toLocaleDateString()}
                </p>
              )}
            </div>
            <div className="flex items-center gap-3">
              <span className="font-medium text-navy">{formatCurrency(gc.currentBalance)}</span>
              <span
                className={
                  gc.status === "ACTIVE"
                    ? "badge-success"
                    : gc.status === "CANCELLED" || gc.status === "EXPIRED"
                      ? "badge-error"
                      : "badge-neutral"
                }
              >
                {gc.status}
              </span>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
