"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import {
  ReceiptText,
  CalendarDays,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Info,
  Ban,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import type { Branch, OrderWithItems } from "@/lib/types";
import { formatCurrency } from "@/lib/currency";
import Spinner from "@/components/Spinner";
import DashboardLayout from "@/components/DashboardLayout";
import Modal from "@/components/Modal";

type Preset = "today" | "yesterday" | "last7" | "last30" | "custom";

const PRESET_LABELS: Record<Preset, string> = {
  today: "Today",
  yesterday: "Yesterday",
  last7: "Last 7 days",
  last30: "Last 30 days",
  custom: "Custom range",
};

/** The backend caps this list; surfaced in the UI rather than silently truncating. */
const RESULT_CAP = 50;

function toDateInput(d: Date) {
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60 * 1000).toISOString().slice(0, 10);
}

function rangeForPreset(preset: Preset): { from: string; to: string } | null {
  const today = new Date();
  const start = new Date(today);
  switch (preset) {
    case "today":
      return { from: toDateInput(today), to: toDateInput(today) };
    case "yesterday":
      start.setDate(start.getDate() - 1);
      return { from: toDateInput(start), to: toDateInput(start) };
    case "last7":
      start.setDate(start.getDate() - 6);
      return { from: toDateInput(start), to: toDateInput(today) };
    case "last30":
      start.setDate(start.getDate() - 29);
      return { from: toDateInput(start), to: toDateInput(today) };
    case "custom":
      return null;
  }
}

export default function OrderHistoryPage() {
  const session = useRequireSession();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchId, setBranchId] = useState(""); // "" = all branches the caller may see

  const initial = rangeForPreset("today")!;
  const [preset, setPreset] = useState<Preset>("today");
  const [fromDate, setFromDate] = useState(initial.from);
  const [toDate, setToDate] = useState(initial.to);

  const [orders, setOrders] = useState<OrderWithItems[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  // "Void/reversal authority" - the backend rejects this from anyone else too, this
  // just avoids showing a cashier a button that would 403.
  const canVoid = session?.user.role === "ADMIN" || session?.user.role === "MANAGER";
  const [voidTarget, setVoidTarget] = useState<OrderWithItems | null>(null);
  const [voidPassword, setVoidPassword] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [isVoiding, setIsVoiding] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  // Managers and cashiers are pinned to their branch by the API, so they get no picker.
  const isPinned = Boolean(session?.user.branchId);
  const canChooseBranch = !isPinned;

  const loadBranches = useCallback(async () => {
    try {
      setBranches(await apiFetch<Branch[]>("/branches"));
    } catch {
      // Non-fatal: the list still works, just without a branch filter.
    } finally {
      setBranchesLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    (async () => {
      await loadBranches();
    })();
  }, [session, loadBranches]);

  // No synchronous setState before the first await; the flag starts true and is
  // re-armed by the filter handlers.
  const load = useCallback(async () => {
    try {
      const fromIso = new Date(`${fromDate}T00:00:00`).toISOString();
      const toIso = new Date(`${toDate}T23:59:59.999`).toISOString();
      const params = new URLSearchParams({ fromDate: fromIso, toDate: toIso });
      if (branchId) params.set("branchId", branchId);

      setOrders(await apiFetch<OrderWithItems[]>(`/orders?${params.toString()}`));
      setError(null);
    } catch {
      setError("Could not load order history.");
    } finally {
      setIsLoading(false);
    }
  }, [branchId, fromDate, toDate]);

  useEffect(() => {
    if (!session || !branchesLoaded) return;
    (async () => {
      await load();
    })();
  }, [session, branchesLoaded, load]);

  function openVoidModal(order: OrderWithItems) {
    setVoidTarget(order);
    setVoidPassword("");
    setVoidReason("");
    setVoidError(null);
  }

  function closeVoidModal() {
    setVoidTarget(null);
  }

  async function handleConfirmVoid() {
    if (!voidTarget) return;
    setIsVoiding(true);
    setVoidError(null);
    try {
      await apiFetch(`/orders/${voidTarget.id}/void`, {
        method: "POST",
        body: JSON.stringify({ password: voidPassword, reason: voidReason || undefined }),
      });
      setVoidTarget(null);
      await load();
    } catch (e) {
      setVoidError(e instanceof ApiError ? e.message : "This order could not be voided.");
    } finally {
      setIsVoiding(false);
    }
  }

  function handlePresetChange(next: Preset) {
    setPreset(next);
    const range = rangeForPreset(next);
    if (range) {
      setIsLoading(true);
      setFromDate(range.from);
      setToDate(range.to);
    }
  }

  if (!session) return null;

  const total = orders.reduce((sum, o) => sum + Number(o.totalAmount), 0);

  return (
    <DashboardLayout session={session}>
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <ReceiptText className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Order History</h1>
            <p className="text-sm text-muted-text">
              {session.user.name} · {isPinned ? "Your branch" : "All branches"}
            </p>
          </div>
        </div>
      </div>

      <div className="card flex flex-wrap items-end gap-4 p-5">
        {canChooseBranch && (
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
        )}

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Date range</span>
          <select
            value={preset}
            onChange={(e) => handlePresetChange(e.target.value as Preset)}
            className="input"
          >
            {(Object.keys(PRESET_LABELS) as Preset[]).map((p) => (
              <option key={p} value={p}>
                {PRESET_LABELS[p]}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">From</span>
          <input
            type="date"
            value={fromDate}
            max={toDate}
            onChange={(e) => {
              setIsLoading(true);
              setFromDate(e.target.value);
              setPreset("custom");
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
              setPreset("custom");
            }}
            className="input"
          />
        </label>

        <div className="flex items-center gap-2 pb-2 text-sm text-muted-text">
          <CalendarDays className="h-4 w-4 text-teal" />
          {fromDate === toDate ? fromDate : `${fromDate} → ${toDate}`}
        </div>
      </div>

      {error && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      {!isLoading && orders.length >= RESULT_CAP && (
        <p className="banner-warning">
          <Info className="h-4 w-4 shrink-0" />
          Showing the {RESULT_CAP} most recent orders in this range. Narrow the dates to see
          earlier ones.
        </p>
      )}

      <div className="card overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-navy text-xs uppercase tracking-wide text-white">
            <tr>
              <th className="w-8 px-4 py-3" />
              <th className="px-4 py-3">Order</th>
              <th className="px-4 py-3">Date &amp; time</th>
              <th className="px-4 py-3">Payment</th>
              <th className="px-4 py-3">Items</th>
              <th className="px-4 py-3 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={6} className="px-4 py-8">
                  <Spinner label="Loading orders..." />
                </td>
              </tr>
            )}
            {!isLoading && !error && orders.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-text">
                  No sales in this range.
                </td>
              </tr>
            )}
            {!isLoading &&
              orders.map((o, i) => {
                const isOpen = expanded === o.id;
                const itemCount = o.items?.reduce((s, it) => s + it.quantity, 0) ?? 0;
                return (
                  <Fragment key={o.id}>
                    <tr
                      onClick={() => setExpanded(isOpen ? null : o.id)}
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
                      <td className="px-4 py-3 font-medium text-dark-text">
                        #{o.id.slice(0, 8)}
                      </td>
                      <td className="px-4 py-3 text-muted-text">
                        {new Date(o.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3">
                        <span className="badge-neutral">{o.paymentMethod}</span>{" "}
                        {o.status === "VOIDED" && <span className="badge-error">Voided</span>}
                      </td>
                      <td className="px-4 py-3 text-muted-text">{itemCount}</td>
                      <td className="px-4 py-3 text-right font-medium text-navy">
                        {formatCurrency(o.totalAmount)}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-t border-zinc-100 bg-light-grey/40">
                        <td />
                        <td colSpan={5} className="px-4 py-3">
                          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-text">
                            Line items
                          </p>
                          <div className="flex flex-col gap-1">
                            {(o.items ?? []).map((it) => (
                              <div
                                key={it.id}
                                className="flex items-center justify-between text-sm"
                              >
                                <span className="text-dark-text">
                                  {it.product?.name ?? "Unknown product"}{" "}
                                  <span className="text-muted-text">×{it.quantity}</span>
                                </span>
                                <span className="text-dark-text">
                                  {formatCurrency(it.subtotal)}
                                </span>
                              </div>
                            ))}
                          </div>
                          {o.status === "VOIDED" && o.voidReason && (
                            <p className="mt-3 text-xs text-muted-text">
                              Void reason: {o.voidReason}
                            </p>
                          )}
                          {canVoid && o.status !== "VOIDED" && (
                            <div className="mt-3 flex justify-end">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openVoidModal(o);
                                }}
                                className="btn-danger !px-3 !py-1.5 text-xs"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                Void this sale
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
          </tbody>
        </table>

        {!isLoading && orders.length > 0 && (
          <div className="flex items-center justify-between border-t border-zinc-200 bg-light-grey px-4 py-3 text-sm">
            <span className="text-muted-text">
              {orders.length} order{orders.length === 1 ? "" : "s"}
            </span>
            <span className="font-semibold text-navy">Total {formatCurrency(total)}</span>
          </div>
        )}
      </div>
    </div>

    {voidTarget && (
      <Modal title="Void this sale" onClose={closeVoidModal}>
        <div className="flex flex-col gap-4">
          <p className="text-sm text-dark-text">
            This reverses order <span className="font-medium">#{voidTarget.id.slice(0, 8)}</span>{" "}
            ({formatCurrency(voidTarget.totalAmount)}) - restocking its items, reversing its
            accounting entries, and undoing any credit, loyalty, or gift-card effects. This
            cannot be undone.
          </p>

          {voidError && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {voidError}
            </p>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">
              Confirm your password to continue
            </span>
            <input
              type="password"
              autoFocus
              value={voidPassword}
              onChange={(e) => setVoidPassword(e.target.value)}
              className="input"
              placeholder="Your account password"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-dark-text">Reason (optional)</span>
            <input
              type="text"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              className="input"
              placeholder="e.g. Customer changed their mind"
            />
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button onClick={closeVoidModal} className="btn-secondary">
              Cancel
            </button>
            <button
              onClick={handleConfirmVoid}
              disabled={isVoiding || !voidPassword}
              className="btn-danger disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isVoiding ? "Voiding..." : "Void sale"}
            </button>
          </div>
        </div>
      </Modal>
    )}
    </DashboardLayout>
  );
}
