"use client";

import { useCallback, useEffect, useState } from "react";
import {
  LayoutDashboard,
  Users,
  UserPlus,
  DollarSign,
  ReceiptText,
  TrendingUp,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Ban,
  RotateCcw,
  CalendarDays,
  Store,
  Monitor,
  Plus,
  Download,
  Percent,
  Wallet,
  Trash2,
  UserX,
  Bot,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { saveSession, roleLabel } from "@/lib/auth";
import { runWithConcurrencyLimit } from "@/lib/concurrency";
import { formatCurrency, getAllCurrencies, type CurrencyOption } from "@/lib/currency";
import { exportToCsv } from "@/lib/csvExport";
import { isInTrial } from "@/lib/trial";
import type { FeatureKey } from "@/lib/features";
import type {
  Branch,
  BranchRevenue,
  CogsSummary,
  HourlySalesBucket,
  LowStockItem,
  RevenueTrendPoint,
  SalesSummary,
  StaffMember,
  TopProduct,
  UserRoleName,
} from "@/lib/types";
import Spinner from "@/components/Spinner";
import Modal from "@/components/Modal";
import Toast from "@/components/Toast";
import { CreateBranchModal, CreateTillModal } from "@/components/BranchTillModals";
import LiveClock from "@/components/LiveClock";
import TrialStatusBanner from "@/components/TrialStatusBanner";
import DashboardLayout from "@/components/DashboardLayout";
import RevenueTrendChart from "@/components/charts/RevenueTrendChart";
import PaymentMethodDonut from "@/components/charts/PaymentMethodDonut";
import TopProductsChart from "@/components/charts/TopProductsChart";
import HourlySalesHeatmap from "@/components/charts/HourlySalesHeatmap";
import BranchComparisonChart from "@/components/charts/BranchComparisonChart";
import TrialUpgradeGate from "@/components/TrialUpgradeGate";
import AiDashboardTab from "@/components/AiDashboardTab";

type Tab = "overview" | "branches" | "staff" | "ai";
type Preset = "today" | "yesterday" | "last2" | "last7" | "last30" | "thisMonth" | "custom";

const PRESET_LABELS: Record<Preset, string> = {
  today: "Today",
  yesterday: "Yesterday",
  last2: "Last 2 days",
  last7: "Last 7 days",
  last30: "Last 30 days",
  thisMonth: "This month",
  custom: "Custom range",
};

const INVITABLE_ROLES: UserRoleName[] = ["ADMIN", "MANAGER", "CASHIER"];
const LOW_STOCK_THRESHOLD = 10;
// Connection-pool fix: caps how many of the per-branch low-stock requests
// (see loadOverview below) are in flight at once, regardless of how many
// branches this tenant has. See lib/concurrency.ts for the full reasoning.
const LOW_STOCK_FANOUT_CONCURRENCY = 3;

const FEATURE_TOGGLES: { key: FeatureKey; label: string; description: string }[] = [
  { key: "loyalty", label: "Loyalty Program", description: "Earning and redeeming points" },
  { key: "giftCards", label: "Gift Cards", description: "Issuing and redeeming cards" },
  { key: "cheques", label: "Cheques", description: "Recording and clearing cheques" },
  { key: "promotions", label: "Promotions", description: "Discounts at checkout" },
];

/** Local YYYY-MM-DD, so <input type="date"> and the presets agree with the user's clock. */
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
    case "last2":
      start.setDate(start.getDate() - 1);
      return { from: toDateInput(start), to: toDateInput(today) };
    case "last7":
      start.setDate(start.getDate() - 6);
      return { from: toDateInput(start), to: toDateInput(today) };
    case "last30":
      start.setDate(start.getDate() - 29);
      return { from: toDateInput(start), to: toDateInput(today) };
    case "thisMonth":
      return {
        from: toDateInput(new Date(today.getFullYear(), today.getMonth(), 1)),
        to: toDateInput(today),
      };
    case "custom":
      return null;
  }
}

export default function AdminDashboardPage() {
  const session = useRequireSession();

  const [tab, setTab] = useState<Tab>("overview");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchId, setBranchId] = useState(""); // "" = all branches

  const initialRange = rangeForPreset("last7")!;
  const [preset, setPreset] = useState<Preset>("last7");
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);

  const [summary, setSummary] = useState<SalesSummary | null>(null);
  const [lowStock, setLowStock] = useState<(LowStockItem & { branchName: string })[]>([]);
  const [lowStockFailed, setLowStockFailed] = useState(false);
  const [isLoadingOverview, setIsLoadingOverview] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // UI-CRIT-01: analytics dashboard charts, same date-range/branch filters as
  // the rest of the Overview tab.
  const [revenueTrend, setRevenueTrend] = useState<RevenueTrendPoint[]>([]);
  const [topProducts, setTopProducts] = useState<TopProduct[]>([]);
  const [hourlySales, setHourlySales] = useState<HourlySalesBucket[]>([]);
  const [branchRevenue, setBranchRevenue] = useState<BranchRevenue[]>([]);
  const [cogs, setCogs] = useState<CogsSummary | null>(null);

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [isLoadingStaff, setIsLoadingStaff] = useState(true);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [staffNotice, setStaffNotice] = useState<string | null>(null);
  const [pendingStaffId, setPendingStaffId] = useState<string | null>(null);
  const [isInviteOpen, setIsInviteOpen] = useState(false);

  // Section 2.2: shown instead of staffNotice specifically for the
  // generated-Staff-ID credential display - the one time these
  // credentials are ever shown, so it must not auto-dismiss.
  const [credentialToast, setCredentialToast] = useState<{
    name: string;
    staffId: string;
    tempPassword: string;
  } | null>(null);

  // Section 2 (Ex-Staff): separate list/loading/error state from the
  // active Staff tab above, same lazy-per-tab-load pattern as staff.
  const [exStaff, setExStaff] = useState<StaffMember[]>([]);
  const [isLoadingExStaff, setIsLoadingExStaff] = useState(true);
  const [exStaffError, setExStaffError] = useState<string | null>(null);

  // Section 2 (Ex-Staff): Delete is a distinct, separate action from
  // Deactivate/Reactivate above (which are completely unchanged) - it
  // needs its own confirm step since it's a stronger, harder-to-undo
  // action, same confirm-modal pattern as every other destructive action
  // in this app (no window.confirm anywhere in the codebase).
  const [deleteTarget, setDeleteTarget] = useState<StaffMember | null>(null);
  const [isDeletingStaff, setIsDeletingStaff] = useState(false);

  const [isBranchModalOpen, setIsBranchModalOpen] = useState(false);
  const [tillModalBranch, setTillModalBranch] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [branchNotice, setBranchNotice] = useState<string | null>(null);

  const [currency, setCurrency] = useState("USD");
  const [isSavingCurrency, setIsSavingCurrency] = useState(false);
  const [currencyNotice, setCurrencyNotice] = useState<string | null>(null);
  const [currencyError, setCurrencyError] = useState<string | null>(null);
  // Populated after mount only, same reasoning as the register page: Intl's currency
  // list can differ between server and client ICU data and trigger a hydration error.
  const [currencyOptions, setCurrencyOptions] = useState<CurrencyOption[]>([]);

  useEffect(() => {
    (async () => {
      if (session?.user.currency) setCurrency(session.user.currency);
      setCurrencyOptions(getAllCurrencies());
    })();
  }, [session]);

  // Loyalty rates are stored as raw decimals (points-per-currency-unit / value-per-point)
  // but shown here as the plain-English ratios an owner actually thinks in - "1 point
  // per $10 spent" and "100 points = $1". Loaded once; the inputs hold the friendly
  // numbers and get converted back to decimals only when saving.
  const [dollarsPerPoint, setDollarsPerPoint] = useState(10);
  const [pointsPerDollar, setPointsPerDollar] = useState(100);
  const [loyaltyRatesLoaded, setLoyaltyRatesLoaded] = useState(false);
  const [isSavingLoyaltyRates, setIsSavingLoyaltyRates] = useState(false);
  const [loyaltyRatesNotice, setLoyaltyRatesNotice] = useState<string | null>(null);
  const [loyaltyRatesError, setLoyaltyRatesError] = useState<string | null>(null);

  useEffect(() => {
    if (!session || tab !== "branches") return;
    (async () => {
      try {
        const rates = await apiFetch<{ earnRate: number; redeemRate: number }>("/loyalty/rates");
        if (rates.earnRate > 0) setDollarsPerPoint(1 / rates.earnRate);
        if (rates.redeemRate > 0) setPointsPerDollar(1 / rates.redeemRate);
      } catch {
        // Non-fatal: the form just keeps its defaults and saving will overwrite them.
      } finally {
        setLoyaltyRatesLoaded(true);
      }
    })();
  }, [session, tab]);

  // Already on the session from login - no extra fetch needed. A missing key defaults
  // to on, matching the backend guard's "absent = enabled" rule.
  const [features, setFeatures] = useState<Record<FeatureKey, boolean>>({
    loyalty: true,
    giftCards: true,
    cheques: true,
    promotions: true,
  });
  const [isSavingFeatures, setIsSavingFeatures] = useState(false);
  const [featuresNotice, setFeaturesNotice] = useState<string | null>(null);
  const [featuresError, setFeaturesError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (session?.user.enabledFeatures) {
        setFeatures((prev) => ({ ...prev, ...session.user.enabledFeatures }));
      }
    })();
  }, [session]);

  function handlePresetChange(next: Preset) {
    setPreset(next);
    const range = rangeForPreset(next);
    if (range) {
      setIsLoadingOverview(true);
      setFromDate(range.from);
      setToDate(range.to);
    }
  }

  const loadBranches = useCallback(async () => {
    try {
      setBranches(await apiFetch<Branch[]>("/branches"));
    } catch {
      setOverviewError("Could not load branches.");
    } finally {
      // Must flip even when the tenant has no branches at all, otherwise the overview
      // effect below never runs and the page sits on its spinner forever.
      setBranchesLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    (async () => {
      await loadBranches();
    })();
  }, [session, loadBranches]);

  // No synchronous setState before the first await, so calling this from an effect
  // doesn't trip react-hooks/set-state-in-effect (same constraint as Product Catalog).
  // The loading flag starts true and is re-armed by the filter change handlers instead.
  const loadOverview = useCallback(async () => {
    try {
      // Date inputs are calendar days; widen them to cover the whole local day so a
      // single-day range isn't an empty instant.
      const fromIso = new Date(`${fromDate}T00:00:00`).toISOString();
      const toIso = new Date(`${toDate}T23:59:59.999`).toISOString();

      const params = new URLSearchParams({ fromDate: fromIso, toDate: toIso });
      if (branchId) params.set("branchId", branchId);
      // Only revenue-trend/hourly-sales read this, but harmless on the others -
      // see orders.service.ts's getRevenueTrend comment for why this exists.
      params.set("tzOffsetMinutes", String(new Date().getTimezoneOffset()));

      const summaryPromise = apiFetch<SalesSummary>(`/orders/summary?${params.toString()}`);
      const revenueTrendPromise = apiFetch<RevenueTrendPoint[]>(
        `/orders/revenue-trend?${params.toString()}`,
      );
      const topProductsPromise = apiFetch<TopProduct[]>(`/orders/top-products?${params.toString()}`);
      const hourlySalesPromise = apiFetch<HourlySalesBucket[]>(
        `/orders/hourly-sales?${params.toString()}`,
      );
      // Deliberately NOT filtered by branchId - this chart's whole point is
      // comparing every branch at once, independent of the branch picker
      // above (which drives the KPIs/low-stock panel instead).
      const branchRevenuePromise = apiFetch<BranchRevenue[]>(
        `/orders/by-branch?fromDate=${fromIso}&toDate=${toIso}`,
      );
      // UI-CRIT-06: COGS/gross profit/margin, same range/branch filters as everything else.
      const cogsPromise = apiFetch<CogsSummary>(`/orders/cogs?${params.toString()}`);

      // Low stock is per-branch on the backend. With "all branches" selected, fan out
      // rather than going serially, and tag each row with its branch name so the owner
      // can see where the shortage is - but capped at LOW_STOCK_FANOUT_CONCURRENCY
      // in-flight at a time (lib/concurrency.ts), not all branches at once. This is
      // the one request count in this load that scales with data (branch count) rather
      // than staying fixed - uncapped, a 10-branch business firing 10 simultaneous
      // requests from one page load, on top of the fixed calls below, could burst past
      // Supabase's shared session-mode pool_size:15 ceiling on its own.
      const targetBranches = branchId ? branches.filter((b) => b.id === branchId) : branches;
      const lowStockPromise = runWithConcurrencyLimit(
        targetBranches.map((b) => () =>
          apiFetch<LowStockItem[]>(`/inventory/${b.id}/low-stock?threshold=${LOW_STOCK_THRESHOLD}`)
            .then((items) => ({
              ok: true,
              items: items.map((i) => ({ ...i, branchName: b.name })),
            }))
            // Never collapse a failure into an empty list here: an empty low-stock panel
            // reads as "nothing is running low", which is the opposite of "we don't know".
            .catch(() => ({ ok: false, items: [] as (LowStockItem & { branchName: string })[] })),
        ),
        LOW_STOCK_FANOUT_CONCURRENCY,
      );

      const [summaryData, lowStockGroups, revenueTrendData, topProductsData, hourlySalesData, branchRevenueData, cogsData] =
        await Promise.all([
          summaryPromise,
          lowStockPromise,
          revenueTrendPromise,
          topProductsPromise,
          hourlySalesPromise,
          branchRevenuePromise,
          cogsPromise,
        ]);
      setSummary(summaryData);
      setLowStock(
        lowStockGroups.flatMap((g) => g.items).sort((a, b) => a.quantity - b.quantity),
      );
      setLowStockFailed(lowStockGroups.some((g) => !g.ok));
      setRevenueTrend(revenueTrendData);
      setTopProducts(topProductsData);
      setHourlySales(hourlySalesData);
      setBranchRevenue(branchRevenueData);
      setCogs(cogsData);
      setOverviewError(null);
    } catch {
      setOverviewError("Could not load dashboard data.");
    } finally {
      setIsLoadingOverview(false);
    }
  }, [branchId, fromDate, toDate, branches]);

  useEffect(() => {
    // Gated on branches having *resolved*, not on there being any - a newly approved
    // business has none yet, and it should still see a zeroed overview.
    if (!session || !branchesLoaded) return;
    (async () => {
      await loadOverview();
    })();
  }, [session, branchesLoaded, loadOverview]);

  // Same no-synchronous-setState constraint as loadOverview above.
  const loadStaff = useCallback(async () => {
    try {
      setStaff(await apiFetch<StaffMember[]>("/staff"));
      setStaffError(null);
    } catch (e) {
      setStaffError(
        e instanceof ApiError && e.status === 403
          ? "Only a business admin can manage staff."
          : "Could not load staff.",
      );
    } finally {
      setIsLoadingStaff(false);
    }
  }, []);

  // Layout change: Ex-Staff is no longer its own tab - it's a second
  // section on this same Staff tab, so it loads alongside loadStaff below
  // rather than on a separate tab condition. Kept as its own function/
  // state (not merged into loadStaff) since it's a different endpoint with
  // its own loading/error state - only the *trigger* is now shared.
  const loadExStaff = useCallback(async () => {
    try {
      setExStaff(await apiFetch<StaffMember[]>("/staff/ex-staff"));
      setExStaffError(null);
    } catch (e) {
      setExStaffError(
        e instanceof ApiError && e.status === 403
          ? "Only a business admin can view Ex-Staff."
          : "Could not load Ex-Staff.",
      );
    } finally {
      setIsLoadingExStaff(false);
    }
  }, []);

  useEffect(() => {
    if (!session || tab !== "staff") return;
    (async () => {
      await Promise.all([loadStaff(), loadExStaff()]);
    })();
  }, [session, tab, loadStaff, loadExStaff]);

  async function handleToggleActive(member: StaffMember) {
    setPendingStaffId(member.id);
    setStaffError(null);
    setStaffNotice(null);
    const action = member.isActive ? "deactivate" : "reactivate";
    try {
      await apiFetch(`/staff/${member.id}/${action}`, { method: "PATCH" });
      setStaffNotice(`${member.name} has been ${member.isActive ? "deactivated" : "reactivated"}.`);
      await loadStaff();
    } catch (e) {
      setStaffError(e instanceof ApiError ? e.message : `Could not ${action} this staff member.`);
    } finally {
      setPendingStaffId(null);
    }
  }

  // Section 2 (Ex-Staff): distinct from handleToggleActive above - a
  // separate action, own confirm step (deleteTarget), own endpoint.
  async function handleDeleteStaff() {
    if (!deleteTarget) return;
    setIsDeletingStaff(true);
    setStaffError(null);
    try {
      await apiFetch(`/staff/${deleteTarget.id}/delete`, { method: "PATCH" });
      setStaffNotice(`${deleteTarget.name} has been deleted and moved to Ex-Staff.`);
      setDeleteTarget(null);
      // Layout change: Ex-Staff is now on the same page, not a separate
      // tab - reload both so the deleted member shows up immediately
      // without needing to navigate anywhere.
      await Promise.all([loadStaff(), loadExStaff()]);
    } catch (e) {
      setStaffError(e instanceof ApiError ? e.message : "Could not delete this staff member.");
    } finally {
      setIsDeletingStaff(false);
    }
  }

  async function handleSaveCurrency() {
    if (!session) return;
    setIsSavingCurrency(true);
    setCurrencyError(null);
    setCurrencyNotice(null);
    try {
      await apiFetch(`/admin/tenants/${session.user.tenantId}/currency`, {
        method: "PATCH",
        body: JSON.stringify({ currency }),
      });
      // Update the stored session so every screen picks up the new currency right
      // away, without forcing a re-login.
      saveSession({ ...session, user: { ...session.user, currency } });
      setCurrencyNotice(`Business currency set to ${currency}.`);
    } catch (e) {
      setCurrencyError(e instanceof ApiError ? e.message : "Could not update the currency.");
    } finally {
      setIsSavingCurrency(false);
    }
  }

  async function handleSaveLoyaltyRates() {
    if (!session) return;
    setIsSavingLoyaltyRates(true);
    setLoyaltyRatesError(null);
    setLoyaltyRatesNotice(null);
    try {
      await apiFetch(`/admin/tenants/${session.user.tenantId}/loyalty-rates`, {
        method: "PATCH",
        body: JSON.stringify({
          earnRate: dollarsPerPoint > 0 ? 1 / dollarsPerPoint : 0,
          redeemRate: pointsPerDollar > 0 ? 1 / pointsPerDollar : 0,
        }),
      });
      setLoyaltyRatesNotice("Loyalty program rates updated.");
    } catch (e) {
      setLoyaltyRatesError(e instanceof ApiError ? e.message : "Could not update the loyalty rates.");
    } finally {
      setIsSavingLoyaltyRates(false);
    }
  }

  function toggleFeature(key: FeatureKey) {
    setFeatures((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function handleSaveFeatures() {
    if (!session) return;
    setIsSavingFeatures(true);
    setFeaturesError(null);
    setFeaturesNotice(null);
    try {
      await apiFetch(`/admin/tenants/${session.user.tenantId}/features`, {
        method: "PATCH",
        body: JSON.stringify({ enabledFeatures: features }),
      });
      // Same immediate-effect pattern as currency: update the stored session so every
      // screen picks up the new toggles right away, without forcing a re-login.
      saveSession({ ...session, user: { ...session.user, enabledFeatures: features } });
      setFeaturesNotice("Feature settings updated.");
    } catch (e) {
      setFeaturesError(e instanceof ApiError ? e.message : "Could not update feature settings.");
    } finally {
      setIsSavingFeatures(false);
    }
  }

  if (!session) return null;

  const avgSale =
    summary && summary.transactionCount > 0 ? summary.totalSales / summary.transactionCount : 0;

  function exportOverview() {
    const branchLabel = branches.find((b) => b.id === branchId)?.name ?? "All branches";
    const rows: (string | number)[][] = [
      ["Date range", fromDate === toDate ? fromDate : `${fromDate} to ${toDate}`],
      ["Branch", branchLabel],
      ["Total sales", summary?.totalSales ?? 0],
      ["Transactions", summary?.transactionCount ?? 0],
      ["Average sale", avgSale],
      ["COGS", cogs?.cogs ?? 0],
      ["Gross profit", cogs?.grossProfit ?? 0],
      ["Gross margin %", (cogs?.grossMarginPct ?? 0).toFixed(1)],
      [],
      ["Payment method", "Amount"],
      ...Object.entries(summary?.byPaymentMethod ?? {}).map(([method, amount]) => [
        method,
        amount,
      ]),
    ];
    exportToCsv(`sales-overview-${fromDate}-to-${toDate}`, [], rows);
  }

  return (
    <DashboardLayout session={session}>
    <div
      className={`mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 ${
        tab === "overview" ? "h-full min-h-0 overflow-hidden" : "flex-1"
      }`}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy">
            <LayoutDashboard className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-navy">Owner Dashboard</h1>
            <p className="text-sm text-muted-text">
              {session.user.name} · {roleLabel(session.user.role)}
            </p>
          </div>
        </div>
        <LiveClock />
      </div>

      <TrialStatusBanner user={session.user} />

      <div className="flex shrink-0 gap-1 border-b border-zinc-200">
        <TabButton
          active={tab === "overview"}
          onClick={() => setTab("overview")}
          icon={<TrendingUp className="h-4 w-4" />}
        >
          Overview
        </TabButton>
        <TabButton
          active={tab === "branches"}
          onClick={() => setTab("branches")}
          icon={<Store className="h-4 w-4" />}
        >
          Branches &amp; Tills
        </TabButton>
        <TabButton
          active={tab === "staff"}
          onClick={() => setTab("staff")}
          icon={<Users className="h-4 w-4" />}
        >
          Staff
        </TabButton>
        <TabButton
          active={tab === "ai"}
          onClick={() => setTab("ai")}
          icon={<Bot className="h-4 w-4" />}
        >
          AI Dashboard
        </TabButton>
      </div>

      {tab === "overview" && (
        <div className="flex min-h-0 flex-1 flex-col gap-6">
          <div className="card flex shrink-0 flex-wrap items-end gap-4 p-5">
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-dark-text">Branch</span>
              <select
                value={branchId}
                onChange={(e) => {
                  setIsLoadingOverview(true);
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
                  setIsLoadingOverview(true);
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
                  setIsLoadingOverview(true);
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

            <button
              onClick={exportOverview}
              disabled={!summary}
              className="btn-secondary ml-auto disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </button>
          </div>

          {overviewError && (
            <p className="banner-error shrink-0">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {overviewError}
            </p>
          )}

          {isLoadingOverview ? (
            <div className="flex flex-1 items-center justify-center">
              <Spinner label="Loading sales data..." />
            </div>
          ) : (
            // Scrolls internally: the filter bar/error banner above stay pinned,
            // this is where everything that grew once the analytics charts were
            // added (KPIs, 5 charts, branch comparison, low stock) actually lives.
            // Previously this whole tab was overflow-hidden top to bottom (only
            // the low-stock panel's own list scrolled), which was fine when
            // Overview was just 3 KPI cards + 2 short panels, but silently
            // clipped everything past the fold once there was real content here.
            <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto">
              <div className="grid shrink-0 grid-cols-1 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                <StatCard
                  icon={<DollarSign className="h-5 w-5" />}
                  label="Total sales"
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
                {/* UI-CRIT-06: gross profit = revenue - COGS, using each product's
                    current weighted-average cost, not a cost-at-sale snapshot -
                    see orders.service.ts's getCogs comment. */}
                <StatCard
                  icon={<Wallet className="h-5 w-5" />}
                  label="Gross profit"
                  value={formatCurrency(cogs?.grossProfit ?? 0)}
                />
                <StatCard
                  icon={<Percent className="h-5 w-5" />}
                  label="Gross margin"
                  value={`${(cogs?.grossMarginPct ?? 0).toFixed(0)}%`}
                />
              </div>

              {/* UI-CRIT-01: analytics dashboard charts, same filters as the KPI cards above. */}
              <div className="grid shrink-0 grid-cols-1 gap-6 lg:grid-cols-2">
                <RevenueTrendChart data={revenueTrend} />
                <PaymentMethodDonut byPaymentMethod={summary?.byPaymentMethod ?? {}} />
                <TopProductsChart data={topProducts} />
                <HourlySalesHeatmap data={hourlySales} />
              </div>
              {/* Always all branches, independent of the branch picker above -
                  see the fetch comment in loadOverview. */}
              <div className="shrink-0">
                <BranchComparisonChart data={branchRevenue} />
              </div>

              {/* No more flex-1/min-h-0 forcing this to fill leftover space - the
                  parent scrolls now, so this (and Panel inside it) just take
                  their natural content height like everything above them. */}
              <div className="grid shrink-0 grid-cols-1 gap-6">
                <Panel
                  title={`Low stock alerts (${lowStock.length})`}
                  icon={<AlertTriangle className="h-4 w-4 text-warning" />}
                >
                  {lowStockFailed ? (
                    <div className="banner-error m-4">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      Could not load low-stock data
                      {lowStock.length > 0 && " for every branch"} — this list may be incomplete.
                    </div>
                  ) : null}
                  {lowStock.length === 0 && !lowStockFailed ? (
                    <EmptyRow>Nothing running low.</EmptyRow>
                  ) : (
                    lowStock.map((item, i) => (
                      <div
                        key={item.id}
                        className={`flex items-center justify-between px-5 py-3 text-sm transition-colors duration-150 hover:bg-light-grey ${
                          i % 2 === 1 ? "bg-light-grey/40" : ""
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-dark-text">
                            {item.product?.name ?? "Unknown product"}
                          </p>
                          {!branchId && (
                            <p className="text-xs text-muted-text">{item.branchName}</p>
                          )}
                        </div>
                        <span className={item.quantity <= 0 ? "badge-error" : "badge-warning"}>
                          {item.quantity} left
                        </span>
                      </div>
                    ))
                  )}
                </Panel>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "branches" && (
        <div className="flex flex-col gap-4">
          <div className="card flex flex-wrap items-end justify-between gap-4 p-5">
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-dark-text">Business currency</span>
              <span className="text-xs text-muted-text">
                Every amount across the system is shown in this currency.
              </span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                disabled={currencyOptions.length === 0}
                className="input mt-1 w-64 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {currencyOptions.length === 0 ? (
                  <option value={currency}>Loading currencies...</option>
                ) : (
                  currencyOptions.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name}
                    </option>
                  ))
                )}
              </select>
            </label>
            <button
              onClick={handleSaveCurrency}
              disabled={isSavingCurrency || currency === session.user.currency}
              className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSavingCurrency ? "Saving..." : "Save currency"}
            </button>
          </div>

          {currencyNotice && (
            <p className="banner-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {currencyNotice}
            </p>
          )}
          {currencyError && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {currencyError}
            </p>
          )}

          <div className="card flex flex-wrap items-end justify-between gap-4 p-5">
            <div className="flex flex-wrap gap-6">
              <label className="flex flex-col gap-1">
                <span className="text-sm font-medium text-dark-text">Earning points</span>
                <span className="flex items-center gap-2 text-sm text-dark-text">
                  1 point per $
                  <input
                    type="number"
                    min={0.01}
                    step="0.01"
                    value={dollarsPerPoint}
                    disabled={!loyaltyRatesLoaded}
                    onChange={(e) => setDollarsPerPoint(Number(e.target.value) || 0)}
                    className="input mt-0 w-24 disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  spent
                </span>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-sm font-medium text-dark-text">Redeeming points</span>
                <span className="flex items-center gap-2 text-sm text-dark-text">
                  <input
                    type="number"
                    min={1}
                    step="1"
                    value={pointsPerDollar}
                    disabled={!loyaltyRatesLoaded}
                    onChange={(e) => setPointsPerDollar(Number(e.target.value) || 0)}
                    className="input mt-0 w-24 disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  points = $1
                </span>
              </label>
            </div>
            <button
              onClick={handleSaveLoyaltyRates}
              disabled={isSavingLoyaltyRates || !loyaltyRatesLoaded}
              className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSavingLoyaltyRates ? "Saving..." : "Save loyalty rates"}
            </button>
          </div>

          {loyaltyRatesNotice && (
            <p className="banner-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {loyaltyRatesNotice}
            </p>
          )}
          {loyaltyRatesError && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {loyaltyRatesError}
            </p>
          )}

          <div className="card flex flex-col gap-4 p-5">
            <div>
              <p className="text-sm font-medium text-dark-text">Feature settings</p>
              <p className="text-xs text-muted-text">
                Turning a feature off hides it everywhere and blocks new activity - existing
                data (points, cards, cheques, promotions already created) stays visible but
                dormant until you turn it back on.
              </p>
            </div>
            <div className="flex flex-wrap gap-6">
              {FEATURE_TOGGLES.map(({ key, label, description }) => (
                <FeatureToggleRow
                  key={key}
                  label={label}
                  description={description}
                  enabled={features[key]}
                  onToggle={() => toggleFeature(key)}
                />
              ))}
            </div>
            <button
              onClick={handleSaveFeatures}
              disabled={isSavingFeatures}
              className="btn-primary self-start disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSavingFeatures ? "Saving..." : "Save feature settings"}
            </button>
          </div>

          {featuresNotice && (
            <p className="banner-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {featuresNotice}
            </p>
          )}
          {featuresError && (
            <p className="banner-error">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {featuresError}
            </p>
          )}

          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-text">
              Your branches and the tills at each one. Cashiers pick a till at checkout.
            </p>
            <button onClick={() => setIsBranchModalOpen(true)} className="btn-primary">
              <Plus className="h-4 w-4" />
              Add branch
            </button>
          </div>

          {branchNotice && (
            <p className="banner-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {branchNotice}
            </p>
          )}

          <div className="card overflow-hidden">
            {!branchesLoaded ? (
              <div className="px-5 py-8">
                <Spinner label="Loading branches..." />
              </div>
            ) : branches.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-5 py-12 text-center">
                <Store className="h-8 w-8 text-muted-text" />
                <p className="text-base font-medium text-dark-text">No branches yet</p>
                <p className="max-w-sm text-sm text-muted-text">
                  Add your first branch to start setting up tills and taking sales.
                </p>
              </div>
            ) : (
              branches.map((branch, i) => (
                <div
                  key={branch.id}
                  className={`border-t border-zinc-100 px-5 py-4 transition-colors duration-150 first:border-t-0 hover:bg-light-grey ${
                    i % 2 === 1 ? "bg-light-grey/40" : ""
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Store className="h-4 w-4 text-muted-text" />
                      <div>
                        <p className="font-medium text-dark-text">{branch.name}</p>
                        <p className="text-sm text-muted-text">
                          {branch.location || "No location set"}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setTillModalBranch({ id: branch.id, name: branch.name })}
                      className="btn-secondary"
                    >
                      <Plus className="h-4 w-4" />
                      Add till
                    </button>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {branch.tills.length === 0 ? (
                      <span className="text-sm text-muted-text">No tills yet.</span>
                    ) : (
                      branch.tills.map((till) => (
                        <span
                          key={till.id}
                          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-sm text-dark-text transition-colors duration-150 hover:border-teal hover:text-teal"
                        >
                          <Monitor className="h-3.5 w-3.5 text-muted-text" />
                          {till.label}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "staff" && (
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-text">
                Deactivating keeps a staff member&apos;s full history — accounts are never deleted.
              </p>
              {/* Section 2.1: renamed from "Invite staff" - the underlying
                  handler/state names (isInviteOpen, InviteStaffModal, etc.)
                  are unchanged internals, not user-facing, left alone. */}
              <button onClick={() => setIsInviteOpen(true)} className="btn-primary">
                <UserPlus className="h-4 w-4" />
                Add Staff
              </button>
            </div>

            {staffError && (
              <p className="banner-error">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {staffError}
              </p>
            )}
            {staffNotice && (
              <p className="banner-success">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {staffNotice}
              </p>
            )}

            {/* Layout change: capped to ~8 visible rows, scrollable beyond
                that, with a sticky header so it stays readable while
                scrolling - was a separate tab's full-height table before. */}
            <div className="card overflow-hidden">
              <div className="max-h-[400px] overflow-y-auto">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-navy text-xs uppercase tracking-wide text-white">
                    <tr>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Branch</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoadingStaff && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8">
                          <Spinner label="Loading staff..." />
                        </td>
                      </tr>
                    )}
                    {!isLoadingStaff && staff.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-muted-text">
                          No staff yet.
                        </td>
                      </tr>
                    )}
                    {!isLoadingStaff &&
                      staff.map((member, i) => (
                        <tr
                          key={member.id}
                          className={`border-t border-zinc-100 transition-colors duration-150 hover:bg-light-grey ${
                            i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                          } ${!member.isActive ? "opacity-60" : ""}`}
                        >
                          <td className="px-4 py-3 font-medium text-dark-text">{member.name}</td>
                          <td className="px-4 py-3 text-muted-text">{member.email}</td>
                          <td className="px-4 py-3">
                            <span className="badge-neutral">{roleLabel(member.role)}</span>
                          </td>
                          <td className="px-4 py-3 text-muted-text">{member.branch?.name ?? "—"}</td>
                          <td className="px-4 py-3">
                            <span className={member.isActive ? "badge-success" : "badge-error"}>
                              {member.isActive ? "Active" : "Deactivated"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {member.id === session.user.id ? (
                              <span className="text-xs text-muted-text">You</span>
                            ) : (
                              <div className="flex justify-end gap-2">
                                <button
                                  onClick={() => handleToggleActive(member)}
                                  disabled={pendingStaffId === member.id}
                                  className={member.isActive ? "btn-danger" : "btn-secondary"}
                                >
                                  {pendingStaffId === member.id ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : member.isActive ? (
                                    <>
                                      <Ban className="h-4 w-4" />
                                      Deactivate
                                    </>
                                  ) : (
                                    <>
                                      <RotateCcw className="h-4 w-4" />
                                      Reactivate
                                    </>
                                  )}
                                </button>
                                {/* Section 2 (Ex-Staff): separate from Deactivate above -
                                    own confirm modal (deleteTarget), moves this member
                                    into the Ex-Staff section below instead of toggling
                                    isActive. */}
                                <button
                                  onClick={() => setDeleteTarget(member)}
                                  className="btn-secondary"
                                >
                                  <Trash2 className="h-4 w-4" />
                                  Delete
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Layout change: Ex-Staff is a second section on this same page
              now, not a separate tab - permanently-deleted staff, capped to
              ~3 visible rows with its own scroll area below that. Full
              history (orders, audit log entries) stays intact - this is a
              status change (deletedAt), never a hard delete, so every FK
              reference to these accounts is unaffected. */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <UserX className="h-4 w-4 text-muted-text" />
              <h2 className="text-sm font-semibold text-navy">Ex-Staff</h2>
            </div>
            <p className="text-sm text-muted-text">
              Deleted staff move here permanently - their full history stays intact, and
              they can no longer log in. Adding a new staff member with the same name or
              email later creates a completely separate account; it does not reactivate
              or merge with the entry below.
            </p>

            {exStaffError && (
              <p className="banner-error">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {exStaffError}
              </p>
            )}

            <div className="card overflow-hidden">
              <div className="max-h-[180px] overflow-y-auto">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-navy text-xs uppercase tracking-wide text-white">
                    <tr>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Branch</th>
                      <th className="px-4 py-3">Deleted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoadingExStaff && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8">
                          <Spinner label="Loading Ex-Staff..." />
                        </td>
                      </tr>
                    )}
                    {!isLoadingExStaff && exStaff.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-muted-text">
                          No Ex-Staff yet.
                        </td>
                      </tr>
                    )}
                    {!isLoadingExStaff &&
                      exStaff.map((member, i) => (
                        <tr
                          key={member.id}
                          className={`border-t border-zinc-100 opacity-75 ${
                            i % 2 === 1 ? "bg-light-grey/60" : "bg-white"
                          }`}
                        >
                          <td className="px-4 py-3 font-medium text-dark-text">{member.name}</td>
                          <td className="px-4 py-3 text-muted-text">{member.email}</td>
                          <td className="px-4 py-3">
                            <span className="badge-neutral">{roleLabel(member.role)}</span>
                          </td>
                          <td className="px-4 py-3 text-muted-text">{member.branch?.name ?? "—"}</td>
                          <td className="px-4 py-3 text-muted-text">
                            {member.deletedAt ? new Date(member.deletedAt).toLocaleString() : "—"}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Milestone 5: same soft-upsell pattern as Accounting/CSV import
          (see accounting/page.tsx) - the tab stays clickable during a
          trial, this is what it shows instead of the real feature. The
          backend's @BlockedDuringTrial guard is the real enforcement; this
          is just the matching UX. */}
      {tab === "ai" && isInTrial() && (
        <TrialUpgradeGate
          tenantId={session.user.tenantId ?? ""}
          featureName="AI Dashboard"
          pitch="Ask plain-English questions about your stock and sales, get automatic insight cards, and AI-written chart summaries - all powered by your own real data. Unlock it with Full Access."
        />
      )}
      {tab === "ai" && !isInTrial() && <AiDashboardTab />}

      {isBranchModalOpen && (
        <CreateBranchModal
          tenantId={session.user.tenantId ?? ""}
          onClose={() => setIsBranchModalOpen(false)}
          onCreated={(message) => {
            setIsBranchModalOpen(false);
            setBranchNotice(message);
            loadBranches();
          }}
        />
      )}

      {tillModalBranch && (
        <CreateTillModal
          tenantId={session.user.tenantId ?? ""}
          branch={tillModalBranch}
          onClose={() => setTillModalBranch(null)}
          onCreated={(message) => {
            setTillModalBranch(null);
            setBranchNotice(message);
            loadBranches();
          }}
        />
      )}

      {isInviteOpen && (
        <InviteStaffModal
          branches={branches}
          onClose={() => setIsInviteOpen(false)}
          onInvited={(created) => {
            setIsInviteOpen(false);
            // Section 2.2/2 UX refinement: the generated-Staff-ID credential
            // display moves to a corner toast that never auto-dismisses -
            // this is the only time those credentials are ever shown.
            // Everything else (a real-email add, or any other staffNotice
            // use like deactivate/reactivate) stays the existing inline
            // banner, unchanged.
            if (created.usedGeneratedId && created.tempPassword) {
              setCredentialToast({
                name: created.name,
                staffId: created.email,
                tempPassword: created.tempPassword,
              });
            } else {
              setStaffNotice(
                created.tempPassword
                  ? `${created.name} added. Temporary password: ${created.tempPassword}`
                  : `${created.name} added.`,
              );
            }
            loadStaff();
          }}
        />
      )}

      {/* Section 2 (Ex-Staff): Delete confirm - separate from Deactivate,
          which has no confirm step at all (it's easily reversible via
          Reactivate). Delete is stronger, so it gets one. */}
      {deleteTarget && (
        <Modal title="Delete staff member" onClose={() => setDeleteTarget(null)}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-dark-text">
              Delete <span className="font-semibold">{deleteTarget.name}</span>? They&apos;ll move
              to the Ex-Staff tab and lose access immediately. Their full order/audit history
              stays intact - this cannot be undone from here, unlike Deactivate.
            </p>
            {staffError && (
              <p className="banner-error">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {staffError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteStaff}
                disabled={isDeletingStaff}
                className="btn-danger disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isDeletingStaff ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4" />
                    Delete
                  </>
                )}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Section 2.2/2 UX refinement: corner toast, does not auto-dismiss -
          see components/Toast.tsx. */}
      {credentialToast && (
        <Toast title="Staff added - save these credentials" onClose={() => setCredentialToast(null)}>
          <div className="flex flex-col gap-2 text-sm">
            <p className="text-dark-text">
              <span className="font-medium">{credentialToast.name}</span> has no email, so
              there&apos;s nowhere else these are ever shown. Give them directly to the staff
              member.
            </p>
            <div className="flex flex-col gap-1 rounded-md bg-light-grey p-2.5">
              <span className="text-xs text-muted-text">Staff ID (used as their login)</span>
              <span className="break-all font-mono text-dark-text">{credentialToast.staffId}</span>
            </div>
            <div className="flex flex-col gap-1 rounded-md bg-light-grey p-2.5">
              <span className="text-xs text-muted-text">Temporary password</span>
              <span className="break-all font-mono text-dark-text">
                {credentialToast.tempPassword}
              </span>
            </div>
          </div>
        </Toast>
      )}
    </div>
    </DashboardLayout>
  );
}

function InviteStaffModal({
  branches,
  onClose,
  onInvited,
}: {
  branches: Branch[];
  onClose: () => void;
  // Section 2.2/2 UX refinement: passes the created record up rather than
  // a pre-built message string, so the parent can decide toast (generated
  // Staff ID credentials) vs. the existing inline banner (everything else).
  onInvited: (created: StaffMember) => void;
}) {
  const [form, setForm] = useState({ name: "", email: "", role: "CASHIER", branchId: "" });
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Fix at the source: a Cashier/Manager with no branch assigned breaks
  // POS ("Could not load branches") and is independently blocked from
  // almost everything by BranchScopeGuard. Admin stays branch-less as it
  // already is - shown as "—" in the Staff table, which is correct there.
  const branchRequired = form.role === "CASHIER" || form.role === "MANAGER";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!form.name.trim()) {
      setError("Name is required.");
      return;
    }
    if (branchRequired && !form.branchId) {
      setError("A branch is required for Cashier and Manager roles.");
      return;
    }
    // Section 2.2: email is optional now - branch staff at the target
    // business may not have one. Omitting it entirely (not sending an
    // empty string) is what tells the backend to generate a Staff ID
    // instead of attempting a real invite email. Branch is required
    // regardless of which credential path this ends up taking, same rule
    // either way - checked above before either path is even reached.

    setIsSaving(true);
    try {
      const created = await apiFetch<StaffMember>("/staff", {
        method: "POST",
        body: JSON.stringify({
          name: form.name.trim(),
          ...(form.email.trim() && { email: form.email.trim() }),
          role: form.role,
          ...(form.branchId && { branchId: form.branchId }),
        }),
      });
      onInvited(created);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not add this staff member.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Modal title="Add Staff" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-dark-text">Name</span>
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="input"
            placeholder="Jane Doe"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-dark-text">Email (optional)</span>
          <input
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="input"
            placeholder="jane@example.com"
          />
          <span className="text-xs text-muted-text">
            No email? Leave this blank - a Staff ID and temporary password will be
            generated instead, shown on-screen for you to hand over directly.
          </span>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-dark-text">Role</span>
          <select
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value })}
            className="input"
          >
            {INVITABLE_ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-dark-text">
            Branch{!branchRequired && " (optional)"}
          </span>
          <select
            value={form.branchId}
            onChange={(e) => setForm({ ...form, branchId: e.target.value })}
            className="input"
          >
            <option value="">{branchRequired ? "Select a branch..." : "No specific branch"}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {branchRequired && (
            <span className="text-xs text-muted-text">
              Required for Cashier and Manager - POS and other branch-scoped screens
              depend on it.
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
          <button type="submit" disabled={isSaving} className="btn-primary">
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Adding...
              </>
            ) : (
              <>
                <UserPlus className="h-4 w-4" />
                Add Staff
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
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

function FeatureToggleRow({
  label,
  description,
  enabled,
  onToggle,
}: {
  label: string;
  description: string;
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-start gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        onClick={onToggle}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${
          enabled ? "bg-teal" : "bg-zinc-300"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-150 ${
            enabled ? "left-[22px]" : "left-0.5"
          }`}
        />
      </button>
      <div>
        <p className="text-sm font-medium text-dark-text">{label}</p>
        <p className="text-xs text-muted-text">{description}</p>
      </div>
    </div>
  );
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
        <p className="text-sm text-muted-text">{label}</p>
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
    <div className="card flex min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-2 border-b border-zinc-100 bg-light-grey px-5 py-3 text-sm font-medium text-navy">
        {icon}
        {title}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}

function EmptyRow({ children }: { children: React.ReactNode }) {
  return <div className="px-5 py-6 text-sm text-muted-text">{children}</div>;
}
