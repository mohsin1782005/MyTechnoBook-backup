"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Store,
  DollarSign,
  ReceiptText,
  TrendingUp,
  AlertTriangle,
  ArrowLeftRight,
  ArrowDownLeft,
  ArrowUpRight,
  AlertCircle,
  User,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch } from "@/lib/api";
import { formatCurrency } from "@/lib/currency";
import type {
  Branch,
  HourlySalesBucket,
  LowStockItem,
  OrderWithItems,
  PaginatedOrders,
  RevenueTrendPoint,
  SalesSummary,
  StockTransfer,
  TopProduct,
  TransferStatus,
} from "@/lib/types";
import Spinner from "@/components/Spinner";
import LiveClock from "@/components/LiveClock";
import DashboardLayout from "@/components/DashboardLayout";
import RevenueTrendChart from "@/components/charts/RevenueTrendChart";
import PaymentMethodDonut from "@/components/charts/PaymentMethodDonut";
import TopProductsChart from "@/components/charts/TopProductsChart";
import HourlySalesHeatmap from "@/components/charts/HourlySalesHeatmap";

type Preset = "today" | "yesterday" | "last7" | "last30";

const PRESET_LABELS: Record<Preset, string> = {
  today: "Today",
  yesterday: "Yesterday",
  last7: "Last 7 days",
  last30: "Last 30 days",
};

const LOW_STOCK_THRESHOLD = 10;

function toDateInput(d: Date) {
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60 * 1000).toISOString().slice(0, 10);
}

function rangeForPreset(preset: Preset): { from: string; to: string } {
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
  }
}

export default function ManagerDashboardPage() {
  const session = useRequireSession();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [preset, setPreset] = useState<Preset>("today");

  const [summary, setSummary] = useState<SalesSummary | null>(null);
  const [lowStock, setLowStock] = useState<LowStockItem[]>([]);
  const [lowStockFailed, setLowStockFailed] = useState(false);
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [orders, setOrders] = useState<OrderWithItems[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // UI-CRIT-01: analytics charts, scoped to this manager's branch same as
  // everything else on this page. No branch-comparison chart - a single
  // branch's own dashboard has nothing to compare against.
  const [revenueTrend, setRevenueTrend] = useState<RevenueTrendPoint[]>([]);
  const [topProducts, setTopProducts] = useState<TopProduct[]>([]);
  const [hourlySales, setHourlySales] = useState<HourlySalesBucket[]>([]);

  // A manager is normally pinned to the branch they were assigned on the Staff tab.
  // Managers with no assignment (and admins viewing this page) get a picker instead,
  // so the screen still works rather than showing nothing.
  const assignedBranchId = session?.user.branchId ?? null;
  const isPinned = Boolean(assignedBranchId);

  const loadBranches = useCallback(async () => {
    try {
      const data = await apiFetch<Branch[]>("/branches");
      setBranches(data);
      const preferred =
        assignedBranchId && data.some((b) => b.id === assignedBranchId)
          ? assignedBranchId
          : (data[0]?.id ?? "");
      setBranchId(preferred);
    } catch {
      setError("Could not load branches.");
    } finally {
      // Must flip even when the tenant has no branches, otherwise the effect below
      // never runs and the page sits on its spinner forever.
      setBranchesLoaded(true);
    }
  }, [assignedBranchId]);

  useEffect(() => {
    if (!session) return;
    (async () => {
      await loadBranches();
    })();
  }, [session, loadBranches]);

  // No synchronous setState before the first await (same constraint as the other
  // dashboards); the loading flag starts true and is re-armed by the filter handlers.
  const loadData = useCallback(async () => {
    // A tenant with no branches yet has nothing branch-scoped to fetch, but the
    // spinner still has to come down - hence clearing the flag rather than returning.
    if (!branchId) {
      setIsLoading(false);
      return;
    }
    try {
      const { from, to } = rangeForPreset(preset);
      const fromIso = new Date(`${from}T00:00:00`).toISOString();
      const toIso = new Date(`${to}T23:59:59.999`).toISOString();
      // See orders.service.ts's getRevenueTrend comment for why this is sent.
      const tzOffsetMinutes = new Date().getTimezoneOffset();

      const [summaryData, lowStockData, transferData, orderData, revenueTrendData, topProductsData, hourlySalesData] =
        await Promise.all([
          apiFetch<SalesSummary>(
            `/orders/summary?branchId=${branchId}&fromDate=${fromIso}&toDate=${toIso}`,
          ),
          // Never collapse a failure into an empty list: an empty low-stock panel reads as
          // "nothing is running low", which is the opposite of "we don't know".
          apiFetch<LowStockItem[]>(`/inventory/${branchId}/low-stock?threshold=${LOW_STOCK_THRESHOLD}`)
            .then((items) => ({ ok: true, items }))
            .catch(() => ({ ok: false, items: [] as LowStockItem[] })),
          apiFetch<StockTransfer[]>(`/stock-transfers?branchId=${branchId}`).catch(() => []),
          // GET /orders returns a {data,total,page,pageSize} envelope (UI-HIGH-01) -
          // this was missed when that pagination change went in and would have
          // crashed this page's orders.slice() call at runtime with a real branch.
          apiFetch<PaginatedOrders>(
            `/orders?branchId=${branchId}&fromDate=${fromIso}&toDate=${toIso}&pageSize=20`,
          )
            .then((r) => r.data)
            .catch(() => [] as OrderWithItems[]),
          apiFetch<RevenueTrendPoint[]>(
            `/orders/revenue-trend?branchId=${branchId}&fromDate=${fromIso}&toDate=${toIso}&tzOffsetMinutes=${tzOffsetMinutes}`,
          ),
          apiFetch<TopProduct[]>(
            `/orders/top-products?branchId=${branchId}&fromDate=${fromIso}&toDate=${toIso}`,
          ),
          apiFetch<HourlySalesBucket[]>(
            `/orders/hourly-sales?branchId=${branchId}&fromDate=${fromIso}&toDate=${toIso}&tzOffsetMinutes=${tzOffsetMinutes}`,
          ),
        ]);

      setSummary(summaryData);
      setLowStock([...lowStockData.items].sort((a, b) => a.quantity - b.quantity));
      setLowStockFailed(!lowStockData.ok);
      setTransfers(transferData);
      setOrders(orderData);
      setRevenueTrend(revenueTrendData);
      setTopProducts(topProductsData);
      setHourlySales(hourlySalesData);
      setError(null);
    } catch {
      setError("Could not load dashboard data.");
    } finally {
      setIsLoading(false);
    }
  }, [branchId, preset]);

  useEffect(() => {
    if (!session || !branchesLoaded) return;
    (async () => {
      await loadData();
    })();
  }, [session, branchesLoaded, loadData]);

  if (!session) return null;

  const branchName = branches.find((b) => b.id === branchId)?.name ?? "—";
  const avgSale =
    summary && summary.transactionCount > 0 ? summary.totalSales / summary.transactionCount : 0;
  const openTransfers = transfers.filter(
    (t) => t.status === "PENDING" || t.status === "IN_TRANSIT",
  );

  return (
    <DashboardLayout session={session}>
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <Store className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Manager Dashboard</h1>
            {/* Section 1.7: persistent tag identifying who's signed in,
                same pattern as POS's header. */}
            <p
              className="flex items-center gap-1.5 text-sm text-muted-text"
              title={`Signed in as ${session.user.name}`}
            >
              <User className="h-3.5 w-3.5" />
              {session.user.name} · {isPinned ? branchName : "All branches available"}
            </p>
          </div>
        </div>
        <LiveClock />
      </div>

      <div className="card flex flex-wrap items-end gap-4 p-5">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Branch</span>
          {isPinned ? (
            <span className="inline-flex items-center gap-2 rounded-md bg-light-grey px-3 py-2 text-sm font-medium text-navy">
              <Store className="h-4 w-4 text-teal" />
              {branchName}
            </span>
          ) : (
            <select
              value={branchId}
              onChange={(e) => {
                setIsLoading(true);
                setBranchId(e.target.value);
              }}
              className="input"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-dark-text">Period</span>
          <select
            value={preset}
            onChange={(e) => {
              setIsLoading(true);
              setPreset(e.target.value as Preset);
            }}
            className="input"
          >
            {(Object.keys(PRESET_LABELS) as Preset[]).map((p) => (
              <option key={p} value={p}>
                {PRESET_LABELS[p]}
              </option>
            ))}
          </select>
        </label>

        {openTransfers.length > 0 && (
          <div className="flex items-center gap-2 pb-2 text-sm text-warning">
            <ArrowLeftRight className="h-4 w-4" />
            {openTransfers.length} transfer{openTransfers.length === 1 ? "" : "s"} needing action
          </div>
        )}
      </div>

      {error && (
        <p className="banner-error">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Spinner label="Loading branch data..." />
        </div>
      ) : !branchId ? (
        <div className="card flex flex-col items-center gap-2 px-4 py-16 text-center">
          <Store className="h-8 w-8 text-muted-text" />
          <p className="text-base font-medium text-dark-text">No branches yet</p>
          <p className="max-w-sm text-sm text-muted-text">
            This business has no branches set up. An owner needs to add one before there is
            any branch data to show here.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              icon={<DollarSign className="h-5 w-5" />}
              label={`Sales · ${PRESET_LABELS[preset]}`}
              value={formatCurrency(summary?.totalSales ?? 0)}
            />
            <StatCard
              icon={<ReceiptText className="h-5 w-5" />}
              label="Transactions"
              value={String(summary?.transactionCount ?? 0)}
            />
            <StatCard
              icon={<TrendingUp className="h-5 w-5" />}
              label="Average sale"
              value={formatCurrency(avgSale)}
            />
          </div>

          {/* UI-CRIT-01: same three charts as the Admin dashboard, scoped to
              this manager's branch - no branch-comparison chart, there's
              nothing else here to compare against. */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <RevenueTrendChart data={revenueTrend} />
            <PaymentMethodDonut byPaymentMethod={summary?.byPaymentMethod ?? {}} />
            <TopProductsChart data={topProducts} />
            <HourlySalesHeatmap data={hourlySales} />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Panel
              title={`Low stock (${lowStock.length})`}
              icon={<AlertTriangle className="h-4 w-4 text-warning" />}
            >
              {lowStockFailed ? (
                <div className="banner-error m-4">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  Could not load low-stock data — this list may be incomplete.
                </div>
              ) : lowStock.length === 0 ? (
                <EmptyRow>Nothing running low at this branch.</EmptyRow>
              ) : (
                <div className="max-h-80 overflow-y-auto">
                  {lowStock.slice(0, 25).map((item, i) => (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between px-5 py-3 text-sm transition-colors duration-150 hover:bg-light-grey ${
                        i % 2 === 1 ? "bg-light-grey/40" : ""
                      }`}
                    >
                      <span className="min-w-0 truncate font-medium text-dark-text">
                        {item.product?.name ?? "Unknown product"}
                      </span>
                      <span className={item.quantity <= 0 ? "badge-error" : "badge-warning"}>
                        {item.quantity} left
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel
              title={`Stock transfers (${transfers.length})`}
              icon={<ArrowLeftRight className="h-4 w-4 text-teal" />}
            >
              {transfers.length === 0 ? (
                <EmptyRow>No transfers involving this branch.</EmptyRow>
              ) : (
                <div className="max-h-80 overflow-y-auto">
                  {transfers.slice(0, 25).map((t, i) => {
                    const incoming = t.toBranchId === branchId;
                    return (
                      <div
                        key={t.id}
                        className={`flex items-center justify-between gap-3 px-5 py-3 text-sm transition-colors duration-150 hover:bg-light-grey ${
                          i % 2 === 1 ? "bg-light-grey/40" : ""
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {incoming ? (
                            <ArrowDownLeft className="h-4 w-4 shrink-0 text-success" />
                          ) : (
                            <ArrowUpRight className="h-4 w-4 shrink-0 text-warning" />
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-medium text-dark-text">
                              {t.product?.name ?? "Unknown product"}{" "}
                              <span className="text-muted-text">×{t.quantity}</span>
                            </p>
                            <p className="truncate text-xs text-muted-text">
                              {incoming
                                ? `from ${t.fromBranch?.name ?? "—"}`
                                : `to ${t.toBranch?.name ?? "—"}`}
                            </p>
                          </div>
                        </div>
                        <span className={transferBadgeClass(t.status)}>{t.status}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>
          </div>

          <Panel
            title={`Recent sales · ${PRESET_LABELS[preset]} (${orders.length})`}
            icon={<ReceiptText className="h-4 w-4 text-navy" />}
          >
            {orders.length === 0 ? (
              <EmptyRow>No sales at this branch in this period.</EmptyRow>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="bg-light-grey text-xs uppercase tracking-wide text-muted-text">
                  <tr>
                    <th className="px-5 py-2">Order</th>
                    <th className="px-5 py-2">Items</th>
                    <th className="px-5 py-2">Payment</th>
                    <th className="px-5 py-2">Time</th>
                    <th className="px-5 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.slice(0, 20).map((o, i) => (
                    <tr
                      key={o.id}
                      className={`border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                        i % 2 === 1 ? "bg-light-grey/40" : "bg-white"
                      }`}
                    >
                      <td className="px-5 py-3 font-medium text-dark-text">
                        #{o.id.slice(0, 8)}
                      </td>
                      <td className="px-5 py-3 text-muted-text">
                        {o.items?.reduce((sum, it) => sum + it.quantity, 0) ?? 0}
                      </td>
                      <td className="px-5 py-3">
                        <span className="badge-neutral">{o.paymentMethod}</span>
                      </td>
                      <td className="px-5 py-3 text-muted-text">
                        {new Date(o.createdAt).toLocaleString()}
                      </td>
                      <td className="px-5 py-3 text-right font-medium text-navy">
                        {formatCurrency(o.totalAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </>
      )}
    </div>
    </DashboardLayout>
  );
}

function transferBadgeClass(status: TransferStatus) {
  switch (status) {
    case "COMPLETED":
      return "badge-success";
    case "PENDING":
    case "IN_TRANSIT":
      return "badge-warning";
    case "CANCELLED":
    default:
      return "badge-neutral";
  }
}

function StatCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="card flex items-center gap-4 p-5 transition-shadow duration-150 hover:shadow-md">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-teal/10 text-teal">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm text-muted-text">{label}</p>
        <p className="truncate text-2xl font-bold text-navy">{value}</p>
      </div>
    </div>
  );
}

function Panel({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-2 border-b border-zinc-100 bg-light-grey px-5 py-3 text-sm font-medium text-navy">
        {icon}
        {title}
      </div>
      {children}
    </div>
  );
}

function EmptyRow({ children }: { children: React.ReactNode }) {
  return <div className="px-5 py-6 text-sm text-muted-text">{children}</div>;
}
