"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  ShoppingCart,
  Search,
  Plus,
  Minus,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Gift,
  Receipt as ReceiptIcon,
  ArrowLeft,
  ArrowLeftRight,
  Loader2,
  Store,
  FileText,
  ClipboardList,
  Users,
  Star,
  LogOut,
  Boxes,
  Printer,
  PauseCircle,
  FolderOpen,
  Keyboard,
  ShieldCheck,
  User,
} from "lucide-react";
import { useRequireSession } from "@/lib/useSession";
import { apiFetch, ApiError } from "@/lib/api";
import { clearSession, dashboardPathForRole } from "@/lib/auth";
import { formatCurrency, getCurrentCurrency } from "@/lib/currency";
import { isFeatureEnabled } from "@/lib/features";
import { getParkedSales, parkSale, removeParkedSale, type ParkedSale } from "@/lib/parkedSales";
import type {
  Branch,
  CurrencyRate,
  Customer,
  GiftCard,
  LoyaltyAccount,
  LoyaltyRates,
  Order,
  PaginatedProducts,
  Product,
  RealPaymentMethod,
} from "@/lib/types";
import Spinner from "@/components/Spinner";
import LiveClock from "@/components/LiveClock";
import AppBrand from "@/components/AppBrand";
import Modal from "@/components/Modal";
import CustomerSelect from "@/components/CustomerSelect";

// Section 7: popup versions of former full-page screens, loaded on demand
// only when a cashier actually opens one - see the `activePopup` state above.
const OrderHistoryContent = dynamic(
  () => import("@/app/orders/page").then((m) => m.OrderHistoryContent),
  { ssr: false, loading: () => <Spinner label="Loading order history..." /> },
);
const QuotationBuilderClient = dynamic(() => import("@/components/QuotationBuilderClient"), {
  ssr: false,
  loading: () => <Spinner label="Loading quotation builder..." />,
});
// Section 14.1: reuses the same Quotations List content ADMIN/MANAGER see on
// the full /quotations route - GET /quotations itself scopes a CASHIER
// caller to their own quotations server-side, so this "just works" without
// any extra filtering here. ADMIN/MANAGER opening it from POS see every
// quotation at their existing branch/tenant scope, same as the full page.
const QuotationsContent = dynamic(
  () => import("@/app/quotations/page").then((m) => m.QuotationsContent),
  { ssr: false, loading: () => <Spinner label="Loading quotations..." /> },
);
const CrossBranchLookupContent = dynamic(
  () => import("@/app/inventory/lookup/page").then((m) => m.CrossBranchLookupContent),
  { ssr: false, loading: () => <Spinner label="Loading lookup..." /> },
);
const GiftCardsContent = dynamic(
  () => import("@/app/gift-cards/page").then((m) => m.GiftCardsContent),
  { ssr: false, loading: () => <Spinner label="Loading gift cards..." /> },
);
const CustomersContent = dynamic(
  () => import("@/app/customers/page").then((m) => m.CustomersContent),
  { ssr: false, loading: () => <Spinner label="Loading customers..." /> },
);
const InventoryByBranchContent = dynamic(
  () => import("@/app/inventory/page").then((m) => m.InventoryByBranchContent),
  { ssr: false, loading: () => <Spinner label="Loading inventory..." /> },
);

type PaymentSelection = RealPaymentMethod | "GIFT_CARD";

interface CartLine {
  product: Product;
  quantity: number;
}

interface ReceiptData {
  order: Order;
  lines: { name: string; quantity: number; unitPrice: number; subtotal: number }[];
  giftCard: { code: string; amount: number } | null;
  loyalty: { points: number; value: number } | null;
  remainderMethod: RealPaymentMethod;
  // Tax build (Tier 1): subtotal/tax/total are read directly off the real
  // order returned by POST /orders (order.subtotal/taxAmount/totalAmount) -
  // authoritative, server-computed, not a client-side re-derivation. See
  // ReceiptModal below.
}

// Same threshold/coloring convention as Inventory by Branch and Cross-Branch Lookup.
const LOW_STOCK_THRESHOLD = 10;
function stockBadgeClass(quantity: number) {
  if (quantity <= 0) return "badge-error";
  if (quantity <= LOW_STOCK_THRESHOLD) return "badge-warning";
  return "badge-success";
}

const PAYMENT_LABELS: Record<PaymentSelection, string> = {
  CASH: "Cash",
  CARD: "Card",
  BANK: "Bank Account",
  GIFT_CARD: "Gift Card",
  CREDIT: "Credit",
};

export default function PosCheckoutPage() {
  const session = useRequireSession();
  const router = useRouter();

  // Static per session - re-evaluated on each render is cheap (a plain object lookup),
  // no need for state. The backend guard is the real enforcement; this only decides
  // what to render.
  const loyaltyEnabled = isFeatureEnabled("loyalty");
  const giftCardsEnabled = isFeatureEnabled("giftCards");

  // --- Branch / till selection ---
  // A cashier assigned a branch on the Staff tab is pinned to it (the server enforces
  // this too); unassigned staff and admins get a picker instead.
  const assignedBranchId = session?.user.branchId ?? null;
  const isPinnedToBranch = Boolean(assignedBranchId);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState("");
  const [tillId, setTillId] = useState("");
  const [isLoadingSetup, setIsLoadingSetup] = useState(true);
  const [setupError, setSetupError] = useState<string | null>(null);

  // --- Customers (for credit sales and loyalty redemption) - Section 4.3:
  // shared CustomerSelect now owns its own debounced search internally. ---
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const customerId = selectedCustomer?.id ?? "";

  // --- Loyalty ---
  const [loyaltyRates, setLoyaltyRates] = useState<LoyaltyRates | null>(null);
  const [loyaltyAccount, setLoyaltyAccount] = useState<LoyaltyAccount | null>(null);
  const [isLoadingLoyalty, setIsLoadingLoyalty] = useState(false);
  const [loyaltyPointsToRedeem, setLoyaltyPointsToRedeem] = useState(0);
  // A per-sale choice, not automatic - defaults to checked since most sales should earn.
  const [awardLoyaltyPoints, setAwardLoyaltyPoints] = useState(true);

  // --- Product search ---
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  // Barcode scanner quick win: USB scanners act as a keyboard typing into
  // whatever's focused, followed by Enter. Keep this ref so focus can be
  // returned here after any cart interaction steals it.
  const productSearchRef = useRef<HTMLInputElement>(null);
  // F8 shortcut target - see the keyboard-shortcut effect below.
  const paymentSelectRef = useRef<HTMLSelectElement>(null);

  // --- Cart ---
  const [cart, setCart] = useState<CartLine[]>([]);
  const [flashProductId, setFlashProductId] = useState<string | null>(null);

  // UI-HIGH-03: keyboard shortcuts. selectedResultIndex drives arrow-key
  // navigation over the search results (Enter adds the highlighted one,
  // same as the existing single-match auto-add).
  const [selectedResultIndex, setSelectedResultIndex] = useState(-1);

  // UI-MED-08: park/hold sale. Loaded lazily in an effect (not a useState
  // initializer) for the same hydration reason lib/useSession.ts documents -
  // localStorage isn't available during server render.
  const [parkedSales, setParkedSales] = useState<ParkedSale[]>([]);
  const [isParkedListOpen, setIsParkedListOpen] = useState(false);
  useEffect(() => {
    setParkedSales(getParkedSales());
  }, []);

  // Section 7: former full-page navigations (Order History, Cross-Branch
  // Lookup, Gift Cards, Customers) now open as a Modal("popover") over POS
  // instead of leaving the screen - keeps an in-progress cart intact. One
  // union instead of five booleans since only one of these is ever open at
  // once. Each content component is dynamically imported (see below) so a
  // cashier who never opens them doesn't pay for their bundle weight.
  const [activePopup, setActivePopup] = useState<
    | "orders"
    | "quotation"
    | "myQuotations"
    | "lookup"
    | "giftCards"
    | "customers"
    | "inventory"
    | null
  >(null);

  // --- Payment ---
  const [paymentMethod, setPaymentMethod] = useState<PaymentSelection>("CASH");
  const [fallbackMethod, setFallbackMethod] = useState<RealPaymentMethod>("CASH");
  const [giftCardCodeInput, setGiftCardCodeInput] = useState("");
  const [giftCardLookup, setGiftCardLookup] = useState<GiftCard | null>(null);
  const [giftCardAmount, setGiftCardAmount] = useState(0);
  const [giftCardError, setGiftCardError] = useState<string | null>(null);
  const [isLookingUpGiftCard, setIsLookingUpGiftCard] = useState(false);

  // Multi-currency build (Tier 2/3 #4): "" means the tenant's own base
  // currency (existing behavior, untouched) - only offered for CASH,
  // since card/bank settle in whatever currency that account already is
  // and this app has no live payment gateway to convert through (see
  // CRITICAL RULE 5).
  const [currencyRates, setCurrencyRates] = useState<CurrencyRate[]>([]);
  const [tenderedCurrency, setTenderedCurrency] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  // Section 1.4: a Cashier needs a Manager/Admin to approve a credit sale,
  // gift card redemption, or loyalty point redemption at the till - a
  // Manager/Admin completing the sale themselves already is the required
  // authority and never sees this. Same step-up mechanism as Order Void
  // (password re-verified server-side, never trusted from the frontend
  // alone), but against a *different* person's credentials since the
  // cashier isn't themselves authorized for these.
  const [isStepUpModalOpen, setIsStepUpModalOpen] = useState(false);
  const [stepUpEmail, setStepUpEmail] = useState("");
  const [stepUpPassword, setStepUpPassword] = useState("");
  const [stepUpError, setStepUpError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;

    async function load() {
      setIsLoadingSetup(true);
      setSetupError(null);
      try {
        const [branchData, rates, currencyRateData] = await Promise.all([
          apiFetch<Branch[]>("/branches"),
          apiFetch<LoyaltyRates>("/loyalty/rates"),
          // Non-fatal: an empty list just means "no alt currencies offered
          // today," same degrade-gracefully treatment as other optional
          // POS reference data - never blocks checkout itself.
          apiFetch<CurrencyRate[]>("/currency-rates?activeOnly=true").catch(() => []),
        ]);
        setBranches(branchData);
        setLoyaltyRates(rates);
        setCurrencyRates(currencyRateData);
        // Prefer the cashier's assigned branch; fall back to the first branch for
        // unassigned staff (and for admins, who aren't pinned to anywhere).
        const preferred =
          assignedBranchId && branchData.some((b) => b.id === assignedBranchId)
            ? branchData.find((b) => b.id === assignedBranchId)!
            : branchData[0];
        if (preferred) {
          setBranchId(preferred.id);
          setTillId(preferred.tills[0]?.id ?? "");
        }
      } catch {
        setSetupError("Could not load branches. Refresh to try again.");
      } finally {
        setIsLoadingSetup(false);
      }
    }

    load();
  }, [session, assignedBranchId]);

  // Refetch the selected customer's loyalty balance whenever they change - no account
  // yet is a normal state (they haven't purchased before), not an error.
  useEffect(() => {
    if (!session) return;
    (async () => {
      setLoyaltyPointsToRedeem(0);
      setAwardLoyaltyPoints(true);
      if (!customerId) {
        setLoyaltyAccount(null);
        return;
      }
      setIsLoadingLoyalty(true);
      try {
        setLoyaltyAccount(await apiFetch<LoyaltyAccount>(`/loyalty/accounts/${customerId}`));
      } catch {
        setLoyaltyAccount(null);
      } finally {
        setIsLoadingLoyalty(false);
      }
    })();
  }, [session, customerId]);

  const selectedBranch = branches.find((b) => b.id === branchId);

  function handleBranchChange(id: string) {
    setBranchId(id);
    const branch = branches.find((b) => b.id === id);
    setTillId(branch?.tills[0]?.id ?? "");
  }

  async function fetchResults(query: string) {
    if (!query.trim()) {
      setResults([]);
      return;
    }
    const requestId = ++requestIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsSearching(true);
    try {
      const branchParam = branchId ? `&branchId=${encodeURIComponent(branchId)}` : "";
      const result = await apiFetch<PaginatedProducts>(
        `/products?search=${encodeURIComponent(query)}&pageSize=8${branchParam}`,
        { signal: controller.signal },
      );
      if (requestId !== requestIdRef.current) return;
      setResults(result.data);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (requestId !== requestIdRef.current) return;
    } finally {
      if (requestId === requestIdRef.current) setIsSearching(false);
    }
  }

  // Live/debounced search - same pattern as Product Catalog: sequence guard +
  // AbortController so a slow older request can never overwrite a newer one.
  const skipNextDebounce = useRef(true);
  useEffect(() => {
    if (!session) return;
    if (skipNextDebounce.current) {
      skipNextDebounce.current = false;
      return;
    }
    const timeoutId = setTimeout(() => {
      fetchResults(search);
    }, 300);
    return () => clearTimeout(timeoutId);

  }, [search, session]);

  function addToCart(product: Product) {
    setCart((prev) => {
      const existing = prev.find((line) => line.product.id === product.id);
      if (existing) {
        return prev.map((line) =>
          line.product.id === product.id ? { ...line, quantity: line.quantity + 1 } : line,
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
    setFlashProductId(product.id);
    setTimeout(() => setFlashProductId((current) => (current === product.id ? null : current)), 700);
    // Return focus to the search box so the next barcode scan lands here
    // instead of wherever the cashier last clicked.
    setTimeout(() => productSearchRef.current?.focus(), 0);
  }

  function updateQuantity(productId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((line) =>
          line.product.id === productId ? { ...line, quantity: line.quantity + delta } : line,
        )
        .filter((line) => line.quantity > 0),
    );
  }

  function removeLine(productId: string) {
    setCart((prev) => prev.filter((line) => line.product.id !== productId));
  }

  // cartTotal is the pre-tax subtotal (name kept as-is - it's read in several
  // places below that genuinely want the subtotal, not the tax-inclusive
  // figure). Tax build (Tier 1): cartTaxAmount/cartGrandTotal are a live
  // client-side ESTIMATE only, computed from each cart line's product.taxRate
  // - the authoritative figure is always whatever createOrder actually
  // computes and returns server-side (see handleCompleteSale/ReceiptModal,
  // which read the real order.subtotal/taxAmount/totalAmount rather than
  // trusting this estimate). A product with no rate assigned contributes $0,
  // so a business that's never touched Tax Rates sees cartTaxAmount === 0
  // and cartGrandTotal === cartTotal everywhere below, unchanged from
  // before this feature existed.
  const cartTotal = cart.reduce((sum, line) => sum + line.quantity * Number(line.product.unitPrice), 0);
  const cartTaxAmount = cart.reduce((sum, line) => {
    const rate = line.product.taxRate?.isActive ? Number(line.product.taxRate.rate) : 0;
    return sum + line.quantity * Number(line.product.unitPrice) * (rate / 100);
  }, 0);
  const cartGrandTotal = cartTotal + cartTaxAmount;

  // A cashier can apply both a gift card and loyalty points to the same sale - each is
  // capped so together they can never exceed the cart total, and points are additionally
  // capped at the account balance. The backend re-derives and re-validates all of this
  // from the tenant's own stored rate; these are just live UI previews.
  const redeemRate = loyaltyRates?.redeemRate ?? 0;
  const remainingAfterGiftCard = Math.max(0, cartGrandTotal - giftCardAmount);
  const maxRedeemablePoints =
    redeemRate > 0
      ? Math.min(loyaltyAccount?.pointsBalance ?? 0, Math.floor(remainingAfterGiftCard / redeemRate))
      : 0;
  const loyaltyValue = loyaltyPointsToRedeem * redeemRate;

  async function handleLookupGiftCard() {
    setGiftCardError(null);
    setGiftCardLookup(null);
    const code = giftCardCodeInput.trim();
    if (!code) return;
    setIsLookingUpGiftCard(true);
    try {
      const card = await apiFetch<GiftCard>(`/gift-cards/code/${encodeURIComponent(code)}`);
      if (card.status !== "ACTIVE") {
        setGiftCardError(`This gift card is ${card.status.toLowerCase()}.`);
        return;
      }
      if (card.expiryDate && new Date(card.expiryDate) < new Date()) {
        setGiftCardError("This gift card has expired.");
        return;
      }
      setGiftCardLookup(card);
      setGiftCardAmount(Math.min(Number(card.currentBalance), cartGrandTotal));
    } catch {
      setGiftCardError("Gift card not found.");
    } finally {
      setIsLookingUpGiftCard(false);
    }
  }

  function resetForNextSale() {
    setCart([]);
    setPaymentMethod("CASH");
    setFallbackMethod("CASH");
    setTenderedCurrency("");
    setGiftCardCodeInput("");
    setGiftCardLookup(null);
    setGiftCardAmount(0);
    setGiftCardError(null);
    setSelectedCustomer(null);
    setLoyaltyAccount(null);
    setLoyaltyPointsToRedeem(0);
    setAwardLoyaltyPoints(true);
    setSubmitError(null);
    setSearch("");
    setResults([]);
    setIsStepUpModalOpen(false);
    setStepUpEmail("");
    setStepUpPassword("");
    setStepUpError(null);
  }

  // UI-MED-08: saves the active cart client-side and clears the till for the
  // next customer - a real till has to keep moving even when one shopper
  // needs to step away or a payment needs verifying.
  function handleParkSale() {
    if (cart.length === 0) return;
    const entry = parkSale({
      label: selectedCustomer?.name ?? `Walk-in · ${cart.length} item${cart.length === 1 ? "" : "s"}`,
      cart: cart.map((line) => ({ product: line.product, quantity: line.quantity })),
      customer: selectedCustomer,
      paymentMethod,
    });
    setParkedSales((prev) => [...prev, entry]);
    resetForNextSale();
  }

  function handleRetrieveParkedSale(parked: ParkedSale) {
    setCart(parked.cart);
    setSelectedCustomer(parked.customer);
    setPaymentMethod(parked.paymentMethod as PaymentSelection);
    removeParkedSale(parked.id);
    setParkedSales((prev) => prev.filter((s) => s.id !== parked.id));
    setIsParkedListOpen(false);
  }

  // Section 1.4: stepUpCreds is only passed when this is being called from
  // the manager-approval modal's own Approve button (see the modal below) -
  // a plain call (button click, F12) never has it, so a required-but-
  // missing step-up opens the modal and stops here instead of submitting.
  async function handleCompleteSale(stepUpCreds?: { email: string; password: string }) {
    setSubmitError(null);

    if (cart.length === 0) {
      setSubmitError("Add at least one product to the cart.");
      return;
    }
    if (!tillId) {
      setSubmitError("Select a till before completing the sale.");
      return;
    }

    const finalMethod: RealPaymentMethod =
      paymentMethod === "GIFT_CARD" ? fallbackMethod : paymentMethod;

    if (paymentMethod === "GIFT_CARD" && !giftCardLookup) {
      setSubmitError("Look up a valid gift card code first.");
      return;
    }
    if (finalMethod === "CREDIT" && !customerId) {
      setSubmitError("Select a customer for a credit sale.");
      return;
    }

    // Clamped the same way the input itself is clamped - defends against the balance
    // or cart total having changed since the last render.
    const pointsToRedeem = Math.max(0, Math.min(loyaltyPointsToRedeem, maxRedeemablePoints));

    const needsManagerStepUp =
      session?.user.role === "CASHIER" &&
      (finalMethod === "CREDIT" ||
        (paymentMethod === "GIFT_CARD" && giftCardAmount > 0) ||
        pointsToRedeem > 0);

    if (needsManagerStepUp && !stepUpCreds) {
      setStepUpError(null);
      setIsStepUpModalOpen(true);
      return;
    }

    setIsSubmitting(true);
    let giftCardRedeemed = 0;
    const giftCardCodeUsed = giftCardLookup?.code ?? null;

    try {
      if (paymentMethod === "GIFT_CARD" && giftCardLookup) {
        const redeemAmount = Math.min(
          giftCardAmount,
          cartGrandTotal,
          Number(giftCardLookup.currentBalance),
        );
        await apiFetch(`/gift-cards/${giftCardLookup.id}/redeem`, {
          method: "POST",
          // Bug found while restricting standalone redemption: this call was
          // silently dropping stepUpCreds even though the order-creation call
          // right below it passes the same value as managerStepUp. Any
          // Cashier redeeming a gift card at POS (which always requires
          // step-up per Section 1.4) would complete the approval modal, then
          // have this call rejected server-side anyway (requireStepUpForCashier
          // needs managerStepUp in the body for a CASHIER caller) - the sale
          // never actually completed for a Cashier doing a gift-card
          // redemption. Not caught earlier since Order Void and quotation
          // conversion (the other step-up call sites) both already forward
          // it correctly - this one call site was missed.
          body: JSON.stringify({
            amount: redeemAmount,
            ...(stepUpCreds && { managerStepUp: stepUpCreds }),
          }),
        });
        giftCardRedeemed = redeemAmount;
      }

      // Unlike the gift card above, loyalty points are redeemed inside order creation
      // itself (server-side, atomic with the order) - so there's no separate call here
      // and no "already redeemed but order failed" reconciliation risk for points.
      const order = await apiFetch<Order>("/orders", {
        method: "POST",
        body: JSON.stringify({
          branchId,
          tillId,
          paymentMethod: finalMethod,
          items: cart.map((line) => ({
            productId: line.product.id,
            quantity: line.quantity,
            unitPrice: Number(line.product.unitPrice),
          })),
          ...(customerId && { customerId }),
          ...(giftCardRedeemed > 0 && { giftCardAmount: giftCardRedeemed }),
          ...(loyaltyEnabled &&
            customerId && { awardLoyaltyPoints, ...(pointsToRedeem > 0 && { loyaltyPointsRedeemed: pointsToRedeem }) }),
          ...(stepUpCreds && { managerStepUp: stepUpCreds }),
          ...(finalMethod === "CASH" && tenderedCurrency && { tenderedCurrency }),
        }),
      });

      setReceipt({
        order,
        lines: cart.map((line) => ({
          name: line.product.name,
          quantity: line.quantity,
          unitPrice: Number(line.product.unitPrice),
          subtotal: line.quantity * Number(line.product.unitPrice),
        })),
        giftCard: giftCardCodeUsed ? { code: giftCardCodeUsed, amount: giftCardRedeemed } : null,
        loyalty: pointsToRedeem > 0 ? { points: pointsToRedeem, value: pointsToRedeem * redeemRate } : null,
        remainderMethod: finalMethod,
      });
      resetForNextSale();
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "Could not complete the sale.";
      if (giftCardRedeemed > 0) {
        setSubmitError(
          `Gift card ${giftCardCodeUsed} was already redeemed for ${formatCurrency(giftCardRedeemed)}, but creating the order failed (${message}). Do not redeem it again - have an admin reconcile this sale.`,
        );
      } else if (stepUpCreds) {
        // Failed after an explicit manager-approval attempt - most likely
        // wrong credentials or not a manager/admin. Keep the modal open so
        // they can retry without losing the cart or payment selection.
        setStepUpError(message);
      } else {
        setSubmitError(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  // UI-HIGH-03: POS keyboard shortcuts. F-keys and Escape fire regardless of
  // focus (a cashier mid-scan shouldn't have to click away first); +/- and
  // arrow-key result navigation are guarded to skip while actually typing in
  // a text input, so they don't fight normal keyboard use in the search box
  // or a quantity field. +/- adjusts the most recently touched cart line
  // (the last one in the array) rather than a separately-tracked "selected
  // row" - simpler, and matches "I just added it, now fix the quantity."
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      const isTyping = target.tagName === "INPUT" || target.tagName === "TEXTAREA";

      if (e.key === "F2") {
        e.preventDefault();
        productSearchRef.current?.focus();
        return;
      }
      if (e.key === "F12") {
        e.preventDefault();
        if (!isSubmitting && cart.length > 0) handleCompleteSale();
        return;
      }
      if (e.key === "F8") {
        e.preventDefault();
        paymentSelectRef.current?.focus();
        return;
      }
      if (e.key === "Escape") {
        if (isParkedListOpen) {
          setIsParkedListOpen(false);
        } else if (isStepUpModalOpen) {
          setIsStepUpModalOpen(false);
        } else if (!isTyping && cart.length > 0) {
          setCart([]);
        }
        return;
      }

      if (target === productSearchRef.current && results.length > 0) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setSelectedResultIndex((i) => Math.min(i + 1, results.length - 1));
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setSelectedResultIndex((i) => Math.max(i - 1, 0));
          return;
        }
      }

      if (!isTyping && cart.length > 0 && (e.key === "+" || e.key === "=" || e.key === "-" || e.key === "_")) {
        e.preventDefault();
        const lastProductId = cart[cart.length - 1].product.id;
        updateQuantity(lastProductId, e.key === "+" || e.key === "=" ? 1 : -1);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [cart, results, isSubmitting, isParkedListOpen, isStepUpModalOpen]);

  if (!session) return null;

  return (
    <div className="mx-auto flex h-screen w-full max-w-7xl flex-col overflow-hidden px-4 py-3">
      {/* Slim header - fixed height, never competes with the checkout area for space */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy">
            <ShoppingCart className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-semibold leading-tight text-navy">Point of Sale</h1>
            {/* Section 1.7: persistent tag identifying who's operating this
                till - always visible in the header, not just shown once on
                load, so it stays true across parked/retrieved sales too. */}
            <span
              className="inline-flex items-center gap-1 text-sm leading-tight text-muted-text"
              title={`Operating this till as ${session.user.name}`}
            >
              <User className="h-3.5 w-3.5" />
              {session.user.name}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <LiveClock className="text-sm" />
          {isPinnedToBranch ? (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-light-grey px-3 py-1.5 text-sm font-medium text-navy">
              <Store className="h-4 w-4 text-teal" />
              {selectedBranch?.name ?? "Your branch"}
            </span>
          ) : (
            <select
              value={branchId}
              onChange={(e) => handleBranchChange(e.target.value)}
              disabled={isLoadingSetup || branches.length === 0}
              className="input py-1.5 text-sm"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
          <select
            value={tillId}
            onChange={(e) => setTillId(e.target.value)}
            disabled={isLoadingSetup || !selectedBranch || selectedBranch.tills.length === 0}
            className="input py-1.5 text-sm"
          >
            {selectedBranch?.tills.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
          {/* UI-MED-08: park/hold sale - client-only, see lib/parkedSales.ts. */}
          <button
            onClick={handleParkSale}
            disabled={cart.length === 0}
            className="btn-secondary py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            <PauseCircle className="h-4 w-4" />
            Park sale
          </button>
          <button
            onClick={() => setIsParkedListOpen(true)}
            disabled={parkedSales.length === 0}
            className="btn-secondary py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FolderOpen className="h-4 w-4" />
            Parked ({parkedSales.length})
          </button>
          <button
            onClick={() => setActivePopup("orders")}
            className="btn-secondary py-1.5 text-sm"
          >
            <ReceiptIcon className="h-4 w-4" />
            Order history
          </button>
          <button
            onClick={() => setActivePopup("quotation")}
            className="btn-secondary py-1.5 text-sm"
          >
            <FileText className="h-4 w-4" />
            New quotation
          </button>
          {/* Section 14.1: GET /quotations scopes a CASHIER caller to their own
              quotations server-side, so this is genuinely "my" drafts for them -
              ADMIN/MANAGER see their existing full branch/tenant view, same as
              the full /quotations page. */}
          <button
            onClick={() => setActivePopup("myQuotations")}
            className="btn-secondary py-1.5 text-sm"
          >
            <ClipboardList className="h-4 w-4" />
            My Quotations
          </button>
          <button
            onClick={() => setActivePopup("customers")}
            className="btn-secondary py-1.5 text-sm"
          >
            <Users className="h-4 w-4" />
            Customers
          </button>
          {/* Direct from POS's header rather than routed through Order History/Customers -
              a cashier checking "do we have this in stock" or redeeming a gift card
              shouldn't have to detour through an unrelated screen to get there. */}
          <button
            onClick={() => setActivePopup("inventory")}
            className="btn-secondary py-1.5 text-sm"
          >
            <Boxes className="h-4 w-4" />
            Inventory
          </button>
          <button
            onClick={() => setActivePopup("lookup")}
            className="btn-secondary py-1.5 text-sm"
          >
            <ArrowLeftRight className="h-4 w-4" />
            Cross-Branch Lookup
          </button>
          {giftCardsEnabled && (
            <button
              onClick={() => setActivePopup("giftCards")}
              className="btn-secondary py-1.5 text-sm"
            >
              <Gift className="h-4 w-4" />
              Gift Cards
            </button>
          )}
          {/* UI-HIGH-03: on-screen shortcut legend, so the shortcuts are
              discoverable rather than only documented in code. */}
          <span
            title={
              "F2  Focus product search\n" +
              "Enter  Add highlighted / single-match result\n" +
              "↑ / ↓  Move through search results\n" +
              "F8  Focus payment method\n" +
              "F12  Complete sale\n" +
              "Esc  Clear cart\n" +
              "+ / -  Adjust qty of the last item added"
            }
            className="flex h-8 w-8 shrink-0 cursor-help items-center justify-center rounded-md text-muted-text transition-colors duration-150 hover:bg-light-grey hover:text-teal"
          >
            <Keyboard className="h-4 w-4" />
          </span>
          {(session.user.role === "ADMIN" || session.user.role === "MANAGER") && (
            <button
              onClick={() => router.push(dashboardPathForRole(session.user.role))}
              className="btn-secondary py-1.5 text-sm"
            >
              <ArrowLeft className="h-4 w-4" />
              Dashboard
            </button>
          )}
          <button
            onClick={() => {
              clearSession();
              router.push("/login");
            }}
            className="flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium text-muted-text transition-colors duration-150 hover:bg-error-bg hover:text-error"
          >
            <LogOut className="h-4 w-4" />
            Log out
          </button>
          <AppBrand />
        </div>
      </div>

      {setupError && (
        <p className="banner-error mb-3 shrink-0 text-sm">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {setupError}
        </p>
      )}

      {isLoadingSetup ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner label="Loading till setup..." />
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-5">
          {/* Product search + results - its own scroll region */}
          <div className="flex min-h-0 flex-col gap-3 lg:col-span-3">
            <div className="relative shrink-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-text" />
              <input
                ref={productSearchRef}
                autoFocus
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setSelectedResultIndex(-1);
                }}
                onKeyDown={(e) => {
                  // Keyboard-wedge barcode scanners send Enter after the
                  // scanned code types in - on a single exact match, add it
                  // straight to the cart and clear the box for the next scan.
                  // UI-HIGH-03: Up/Down (handled by the window-level shortcut
                  // effect) highlights a result first, in which case Enter
                  // adds *that* one instead - Section 1.3: this path leaves
                  // the search text and result list open afterward, so the
                  // cashier can add several variants from the same result
                  // set (e.g. "Hammer 1.0/2.0/3.0") without retyping, same
                  // as clicking a result already does.
                  if (e.key === "Enter") {
                    if (selectedResultIndex >= 0 && results[selectedResultIndex]) {
                      e.preventDefault();
                      addToCart(results[selectedResultIndex]);
                    } else if (results.length === 1) {
                      e.preventDefault();
                      addToCart(results[0]);
                      setSearch("");
                    }
                  }
                }}
                placeholder="Search products by name... (F2)"
                className="input w-full py-2.5 pl-10 text-base"
              />
            </div>

            <div className="card min-h-0 flex-1 overflow-y-auto">
              {isSearching && (
                <div className="px-4 py-6">
                  <Spinner label="Searching..." />
                </div>
              )}
              {!isSearching && search.trim() && results.length === 0 && (
                <div className="px-4 py-8 text-center text-base text-muted-text">
                  No products found for &ldquo;{search}&rdquo;.
                </div>
              )}
              {!isSearching && !search.trim() && (
                <div className="px-4 py-8 text-center text-base text-muted-text">
                  Start typing to search the catalog.
                </div>
              )}
              {!isSearching &&
                results.map((product, index) => {
                  // Section 1.1: how many of this product are already in the cart, if
                  // any - drives the inline "-" control below.
                  const qtyInCart = cart.find((line) => line.product.id === product.id)?.quantity ?? 0;
                  return (
                    <div
                      key={product.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => addToCart(product)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          addToCart(product);
                        }
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between border-t border-zinc-100 px-4 py-3 text-left transition-colors duration-150 first:border-t-0 hover:bg-light-grey ${
                        index % 2 === 1 ? "bg-light-grey/40" : "bg-white"
                      } ${flashProductId === product.id ? "bg-success-bg" : ""} ${
                        selectedResultIndex === index ? "ring-2 ring-inset ring-teal" : ""
                      }`}
                    >
                      <div>
                        <p className="text-base font-medium text-dark-text">{product.name}</p>
                        <p className="text-sm text-muted-text">
                          {product.sku || "No SKU"} {product.category && `· ${product.category}`}
                        </p>
                        {typeof product.stockQuantity === "number" && (
                          <span className={stockBadgeClass(product.stockQuantity)}>
                            {Math.max(0, product.stockQuantity)} in stock
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-lg font-semibold text-navy">
                          {formatCurrency(product.unitPrice)}
                        </span>
                        {/* Section 1.1: once this product has a quantity in the cart, a
                            "-" appears right here so the cashier can decrement/remove it
                            without a trip to the cart panel. The row itself stays
                            click-to-add (unchanged); each control below stops
                            propagation so it doesn't also fire the row's own click. */}
                        {qtyInCart > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateQuantity(product.id, -1);
                              }}
                              aria-label={`Remove one ${product.name}`}
                              className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-300 text-dark-text transition-colors duration-150 hover:border-error hover:text-error"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-5 text-center text-sm font-semibold text-navy">
                              {qtyInCart}
                            </span>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            addToCart(product);
                          }}
                          aria-label={`Add ${product.name}`}
                          className="flex h-9 w-9 items-center justify-center rounded-full bg-teal text-white transition-transform duration-150 hover:scale-105"
                        >
                          <Plus className="h-5 w-5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Cart + payment - cart list scrolls internally; checkout footer stays pinned */}
          <div className="flex min-h-0 flex-col gap-3 lg:col-span-2">
            <div className="card flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="flex shrink-0 items-center justify-between border-b border-zinc-100 bg-light-grey px-4 py-2">
                <h2 className="text-base font-semibold text-navy">Cart ({cart.length})</h2>
                {cart.length > 0 && (
                  <button
                    onClick={() => setCart([])}
                    className="text-sm font-medium text-error transition-colors duration-150 hover:text-error-dark"
                  >
                    Clear
                  </button>
                )}
              </div>

              {cart.length === 0 ? (
                // Bug fix (production, confirmed via screenshot): this used to have no
                // flex-1/min-h-0, so it sat at its own natural content height regardless of
                // how much room was actually available - unlike the populated-cart branch
                // below, which already correctly shrinks/scrolls via flex-1 + min-h-0. The
                // outer card is a fixed-height flex column with overflow-hidden (the whole
                // POS page is h-screen + overflow-hidden), so when this message's natural
                // height didn't leave enough room for the always-rendered Subtotal/Tax/Total
                // footer below it, the footer got clipped rather than pushed into a scroll
                // area. Matching the populated branch's sizing behavior here means this
                // middle section now shrinks to fit whatever space remains, exactly like the
                // real list already does - the footer can never be squeezed out again.
                <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-8 text-center text-base text-muted-text">
                  Cart is empty. Search and tap a product to add it.
                </div>
              ) : (
                <div className="min-h-0 flex-1 overflow-y-auto">
                  {cart.map((line, index) => (
                    <div
                      key={line.product.id}
                      className={`flex items-center justify-between gap-2 border-t border-zinc-100 px-4 py-2 transition-colors duration-300 first:border-t-0 ${
                        flashProductId === line.product.id ? "bg-success-bg" : index % 2 === 1 ? "bg-light-grey/40" : "bg-white"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-dark-text">{line.product.name}</p>
                        <p className="text-xs text-muted-text">
                          {formatCurrency(line.product.unitPrice)} each
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => updateQuantity(line.product.id, -1)}
                          className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-300 text-dark-text transition-colors duration-150 hover:border-teal hover:text-teal"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <span className="w-6 text-center text-sm font-semibold text-navy">
                          {line.quantity}
                        </span>
                        <button
                          onClick={() => updateQuantity(line.product.id, 1)}
                          className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-300 text-dark-text transition-colors duration-150 hover:border-teal hover:text-teal"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => removeLine(line.product.id)}
                          className="flex h-8 w-8 items-center justify-center rounded-md text-error transition-colors duration-150 hover:bg-error-bg"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex shrink-0 flex-col gap-1 border-t border-zinc-200 bg-light-grey px-4 py-2.5">
                {/* Real gap fix: always visible, not conditional on tax
                    being present - a cashier needs to see the Subtotal/
                    Tax/Total breakdown before completing the sale, not
                    only discover it on the receipt afterward. Shows
                    "Tax $0.00" plainly for an untaxed cart rather than
                    hiding the line, same principle as the receipt always
                    showing Subtotal unconditionally. */}
                <div className="flex items-center justify-between text-sm text-muted-text">
                  <span>Subtotal</span>
                  <span>{formatCurrency(cartTotal)}</span>
                </div>
                <div className="flex items-center justify-between text-sm text-muted-text">
                  <span>Tax</span>
                  <span>{formatCurrency(cartTaxAmount)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-base font-medium text-dark-text">Total</span>
                  <span className="text-2xl font-bold text-navy">{formatCurrency(cartGrandTotal)}</span>
                </div>
              </div>
            </div>

            {/* Payment configuration - compact, scrolls on its own only if it grows past
                45% of the column so the checkout footer below it is never pushed out. */}
            <div className="card flex max-h-[45%] shrink-0 flex-col gap-3 overflow-y-auto p-3">
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium text-dark-text">Customer (optional)</span>
                <CustomerSelect
                  selected={selectedCustomer}
                  onSelect={setSelectedCustomer}
                  placeholder="Search a customer by name, phone, or ID number..."
                />
              </div>

              {customerId && loyaltyEnabled && (
                <div className="flex flex-col gap-2 rounded-lg border border-teal/30 bg-teal/5 p-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-navy">
                    <Star className="h-4 w-4 text-teal" />
                    Loyalty points
                  </div>

                  <label className="flex items-center gap-2 text-sm text-dark-text">
                    <input
                      type="checkbox"
                      checked={awardLoyaltyPoints}
                      onChange={(e) => setAwardLoyaltyPoints(e.target.checked)}
                      className="h-4 w-4 accent-teal"
                    />
                    Award loyalty points for this sale?
                  </label>

                  {isLoadingLoyalty ? (
                    <Spinner label="Checking points balance..." />
                  ) : !loyaltyAccount || loyaltyAccount.pointsBalance <= 0 ? (
                    <p className="text-sm text-muted-text">
                      No points available to redeem for this customer yet.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2 rounded-md bg-white p-2.5">
                      <p className="text-sm text-dark-text">
                        Balance:{" "}
                        <span className="font-semibold text-navy">
                          {loyaltyAccount.pointsBalance} points
                        </span>{" "}
                        <span className="text-muted-text">
                          (≈ {formatCurrency(loyaltyAccount.pointsBalance * redeemRate)})
                        </span>
                      </p>
                      <label className="flex flex-col gap-1">
                        <span className="text-sm text-muted-text">Points to redeem</span>
                        <input
                          type="number"
                          min={0}
                          max={maxRedeemablePoints}
                          step={1}
                          value={loyaltyPointsToRedeem}
                          onChange={(e) =>
                            setLoyaltyPointsToRedeem(
                              Math.max(0, Math.min(Number(e.target.value) || 0, maxRedeemablePoints)),
                            )
                          }
                          className="input py-2 text-base"
                        />
                      </label>
                      {loyaltyPointsToRedeem > 0 && (
                        <p className="text-sm text-muted-text">
                          Applying{" "}
                          <span className="font-semibold text-dark-text">
                            {formatCurrency(loyaltyValue)}
                          </span>{" "}
                          toward this sale.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              <label className="flex flex-col gap-1">
                <span className="text-sm font-medium text-dark-text">Payment method (F8)</span>
                <select
                  ref={paymentSelectRef}
                  value={paymentMethod}
                  onChange={(e) => {
                    const next = e.target.value as PaymentSelection;
                    setPaymentMethod(next);
                    if (next !== "CASH") setTenderedCurrency("");
                  }}
                  className="input py-2 text-base"
                >
                  {(Object.keys(PAYMENT_LABELS) as PaymentSelection[])
                    .filter((method) => method !== "GIFT_CARD" || giftCardsEnabled)
                    .map((method) => (
                      <option key={method} value={method}>
                        {PAYMENT_LABELS[method]}
                      </option>
                    ))}
                </select>
              </label>

              {paymentMethod === "CASH" && currencyRates.length > 0 && (
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium text-dark-text">
                    Currency tendered <span className="text-muted-text">(optional)</span>
                  </span>
                  <select
                    value={tenderedCurrency}
                    onChange={(e) => setTenderedCurrency(e.target.value)}
                    className="input py-2 text-base"
                  >
                    <option value="">{getCurrentCurrency()} (this business&apos;s own currency)</option>
                    {currencyRates.map((r) => (
                      <option key={r.id} value={r.currencyCode}>
                        {r.currencyCode}
                      </option>
                    ))}
                  </select>
                  {tenderedCurrency && (
                    <p className="mt-1 rounded-md bg-teal/5 px-2.5 py-2 text-sm text-navy">
                      Collect{" "}
                      <span className="font-semibold">
                        {formatCurrency(
                          cartGrandTotal *
                            Number(currencyRates.find((r) => r.currencyCode === tenderedCurrency)?.rateToBase ?? 0),
                          tenderedCurrency,
                        )}
                      </span>{" "}
                      at today&apos;s rate.
                    </p>
                  )}
                </label>
              )}

              {paymentMethod === "GIFT_CARD" && giftCardsEnabled && (
                <div className="flex flex-col gap-2 rounded-lg border border-teal/30 bg-teal/5 p-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-navy">
                    <Gift className="h-4 w-4 text-teal" />
                    Gift card
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={giftCardCodeInput}
                      onChange={(e) => setGiftCardCodeInput(e.target.value)}
                      placeholder="Gift card code"
                      className="input flex-1 text-sm"
                    />
                    <button
                      onClick={handleLookupGiftCard}
                      disabled={isLookingUpGiftCard || !giftCardCodeInput.trim()}
                      className="btn-secondary text-sm"
                    >
                      {isLookingUpGiftCard ? <Loader2 className="h-4 w-4 animate-spin" /> : "Look up"}
                    </button>
                  </div>

                  {giftCardError && (
                    <p className="banner-error text-sm">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      {giftCardError}
                    </p>
                  )}

                  {giftCardLookup && (
                    <div className="flex flex-col gap-2 rounded-md bg-white p-2.5">
                      <p className="text-sm text-dark-text">
                        Balance:{" "}
                        <span className="font-semibold text-navy">
                          {formatCurrency(giftCardLookup.currentBalance)}
                        </span>
                      </p>
                      <label className="flex flex-col gap-1">
                        <span className="text-sm text-muted-text">Amount to redeem</span>
                        <input
                          type="number"
                          min={0}
                          max={Math.min(
                            Math.max(0, cartGrandTotal - loyaltyValue),
                            Number(giftCardLookup.currentBalance),
                          )}
                          step="0.01"
                          value={giftCardAmount}
                          onChange={(e) => setGiftCardAmount(Number(e.target.value))}
                          className="input py-2 text-base"
                        />
                      </label>
                      <p className="text-sm text-muted-text">
                        Remaining balance to charge:{" "}
                        <span className="font-semibold text-dark-text">
                          {formatCurrency(Math.max(0, cartGrandTotal - giftCardAmount - loyaltyValue))}
                        </span>
                      </p>
                      <label className="flex flex-col gap-1">
                        <span className="text-sm text-muted-text">
                          Payment method for the remaining balance
                        </span>
                        <select
                          value={fallbackMethod}
                          onChange={(e) => setFallbackMethod(e.target.value as RealPaymentMethod)}
                          className="input py-2 text-base"
                        >
                          <option value="CASH">Cash</option>
                          <option value="CARD">Card</option>
                          <option value="BANK">Bank Account</option>
                          <option value="CREDIT">Credit</option>
                        </select>
                      </label>
                    </div>
                  )}
                </div>
              )}

              {(paymentMethod === "CREDIT" ||
                (paymentMethod === "GIFT_CARD" && fallbackMethod === "CREDIT")) &&
                !customerId && (
                  <p className="banner-warning text-sm">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    Select a customer above for a credit sale.
                  </p>
                )}
            </div>

            {/* Checkout footer - always visible, never part of any scroll region */}
            <div className="flex shrink-0 flex-col gap-2">
              {(giftCardAmount > 0 || loyaltyPointsToRedeem > 0) && paymentMethod !== "GIFT_CARD" && (
                <div className="flex flex-col gap-1 rounded-lg bg-light-grey p-2.5 text-sm">
                  <div className="flex items-center justify-between text-muted-text">
                    <span>Subtotal</span>
                    <span>{formatCurrency(cartTotal)}</span>
                  </div>
                  {cartTaxAmount > 0 && (
                    <div className="flex items-center justify-between text-muted-text">
                      <span>Tax</span>
                      <span>{formatCurrency(cartTaxAmount)}</span>
                    </div>
                  )}
                  {giftCardAmount > 0 && (
                    <div className="flex items-center justify-between text-teal">
                      <span>Gift card</span>
                      <span>-{formatCurrency(giftCardAmount)}</span>
                    </div>
                  )}
                  {loyaltyPointsToRedeem > 0 && (
                    <div className="flex items-center justify-between text-teal">
                      <span>Loyalty points ({loyaltyPointsToRedeem})</span>
                      <span>-{formatCurrency(loyaltyValue)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-t border-zinc-300 pt-1 font-semibold text-navy">
                    <span>Amount due</span>
                    <span>{formatCurrency(Math.max(0, cartGrandTotal - giftCardAmount - loyaltyValue))}</span>
                  </div>
                </div>
              )}

              {submitError && (
                <p className="banner-error text-sm">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {submitError}
                </p>
              )}

              <button
                onClick={() => handleCompleteSale()}
                disabled={isSubmitting || cart.length === 0}
                className="btn-primary py-3.5 text-lg font-semibold shadow-md hover:shadow-lg"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-5 w-5" />
                    Complete Sale
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {activePopup === "orders" && (
        <Modal title="Order History" onClose={() => setActivePopup(null)} size="popover">
          <OrderHistoryContent session={session} />
        </Modal>
      )}

      {activePopup === "quotation" && (
        <Modal title="New Quotation" onClose={() => setActivePopup(null)} size="popover">
          <QuotationBuilderClient onClose={() => setActivePopup(null)} />
        </Modal>
      )}

      {activePopup === "myQuotations" && (
        <Modal title="My Quotations" onClose={() => setActivePopup(null)} size="popover">
          <QuotationsContent session={session} />
        </Modal>
      )}

      {activePopup === "lookup" && (
        <Modal title="Cross-Branch Stock Lookup" onClose={() => setActivePopup(null)} size="popover">
          <CrossBranchLookupContent />
        </Modal>
      )}

      {activePopup === "giftCards" && (
        <Modal title="Gift Cards" onClose={() => setActivePopup(null)} size="popover">
          <GiftCardsContent session={session} />
        </Modal>
      )}

      {activePopup === "customers" && (
        <Modal title="Customers" onClose={() => setActivePopup(null)} size="popover">
          <CustomersContent session={session} />
        </Modal>
      )}

      {activePopup === "inventory" && (
        <Modal title="Inventory by Branch" onClose={() => setActivePopup(null)} size="popover">
          <InventoryByBranchContent session={session} />
        </Modal>
      )}

      {isParkedListOpen && (
        <Modal title="Parked sales" onClose={() => setIsParkedListOpen(false)}>
          {parkedSales.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-text">No sales are parked right now.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {parkedSales
                .slice()
                .sort((a, b) => b.createdAt - a.createdAt)
                .map((parked) => {
                  const parkedTotal = parked.cart.reduce(
                    (sum, line) => sum + line.quantity * Number(line.product.unitPrice),
                    0,
                  );
                  return (
                    <button
                      key={parked.id}
                      onClick={() => handleRetrieveParkedSale(parked)}
                      className="flex items-center justify-between rounded-md border border-zinc-200 px-4 py-3 text-left transition-colors duration-150 hover:border-teal hover:bg-light-grey"
                    >
                      <div>
                        <p className="font-medium text-dark-text">{parked.label}</p>
                        <p className="text-xs text-muted-text">
                          {parked.cart.length} item{parked.cart.length === 1 ? "" : "s"} ·{" "}
                          {new Date(parked.createdAt).toLocaleTimeString()}
                        </p>
                      </div>
                      <span className="font-semibold text-navy">{formatCurrency(parkedTotal)}</span>
                    </button>
                  );
                })}
            </div>
          )}
        </Modal>
      )}

      {/* Section 1.4: manager/admin step-up for CASHIER-initiated credit
          sales, gift card redemption, or loyalty point redemption. Password
          is verified server-side against Supabase directly (POST /orders'
          managerStepUp field) - never trust the frontend alone. */}
      {isStepUpModalOpen && (
        <Modal title="Manager approval required" onClose={() => setIsStepUpModalOpen(false)}>
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3 rounded-lg border border-teal/30 bg-teal/5 p-3">
              <ShieldCheck className="h-5 w-5 shrink-0 text-teal" />
              <p className="text-sm text-dark-text">
                This sale includes{" "}
                {[
                  (paymentMethod === "CREDIT" ||
                    (paymentMethod === "GIFT_CARD" && fallbackMethod === "CREDIT")) &&
                    "a credit sale",
                  paymentMethod === "GIFT_CARD" && giftCardAmount > 0 && "a gift card redemption",
                  loyaltyPointsToRedeem > 0 && "loyalty point redemption",
                ]
                  .filter(Boolean)
                  .join(", ")}
                , which needs a manager or admin to approve. Have them enter their own login
                below.
              </p>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-dark-text">Manager/admin email</span>
              <input
                type="email"
                autoFocus
                value={stepUpEmail}
                onChange={(e) => setStepUpEmail(e.target.value)}
                className="input"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-dark-text">Password</span>
              <input
                type="password"
                value={stepUpPassword}
                onChange={(e) => setStepUpPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && stepUpEmail.trim() && stepUpPassword && !isSubmitting) {
                    e.preventDefault();
                    handleCompleteSale({ email: stepUpEmail.trim(), password: stepUpPassword });
                  }
                }}
                className="input"
              />
            </label>

            {stepUpError && (
              <p className="banner-error text-sm">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {stepUpError}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsStepUpModalOpen(false)}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  handleCompleteSale({ email: stepUpEmail.trim(), password: stepUpPassword })
                }
                disabled={isSubmitting || !stepUpEmail.trim() || !stepUpPassword}
                className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Verifying...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    Approve & complete sale
                  </>
                )}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Section 1.8: popup on top of the POS screen instead of a full-page
          navigation - the cart/search underneath are already reset and
          ready for the next sale (resetForNextSale() ran before this was
          set), so dismissing just clears this overlay, no route change. */}
      {receipt && <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}

// Section 1.8: popup on top of POS instead of a full-page navigation - see
// the {receipt && <ReceiptModal .../>} call site above, rendered alongside
// the already-reset POS screen rather than replacing it. Reuses the shared
// Modal component (size="xl", since a receipt with several line items needs
// more room than a plain confirm dialog) rather than a one-off overlay, so
// it gets Escape/backdrop/X-close for free from the same place every other
// modal in the app does.
function ReceiptModal({ receipt, onClose }: { receipt: ReceiptData; onClose: () => void }) {
  // Tax build (Tier 1): subtotal/tax read straight off the real order - the
  // one thing that actually got posted to the ledger - not recomputed here.
  const orderSubtotal = Number(receipt.order.subtotal);
  const orderTax = Number(receipt.order.taxAmount);
  const orderGrandTotal = Number(receipt.order.totalAmount);
  const total = Math.max(
    0,
    orderGrandTotal - (receipt.giftCard?.amount ?? 0) - (receipt.loyalty?.value ?? 0),
  );

  function handlePrint() {
    window.print();
  }

  // Section 1.5: Enter resets straight to a fresh POS screen for the next
  // transaction - no text input exists on this screen to conflict with, so
  // it fires unconditionally, same as the other POS shortcuts that work
  // regardless of focus. Modal's own Escape/backdrop/X handle dismissal the
  // other ways; this just adds Enter as a faster equivalent.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Enter") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <Modal title="Sale Complete" onClose={onClose} size="xl">
      <div className="flex flex-col items-center gap-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-success-bg">
            <CheckCircle2 className="h-7 w-7 text-success" />
          </div>
          <p className="text-sm text-muted-text">
            {receipt.order.orderNumber ?? `Order #${receipt.order.id.slice(0, 8)}`} · {new Date(receipt.order.createdAt).toLocaleString()}
          </p>
        </div>

      {/* Print-only receipt (Quick win / UI-CRIT-04 basic flow) - hidden on
          screen, shown via the #printable-receipt rule in globals.css when
          the cashier clicks Print Receipt / Ctrl+P. */}
      <div id="printable-receipt" style={{ display: "none" }}>
        <div className="receipt-header">YourPOS</div>
        <div className="receipt-header" style={{ fontWeight: "normal", fontSize: "11px" }}>
          {new Date(receipt.order.createdAt).toLocaleString()}
        </div>
        <div className="receipt-header" style={{ fontWeight: "normal" }}>
          {receipt.order.orderNumber ?? `Order #${receipt.order.id.slice(0, 8)}`}
        </div>
        <div className="receipt-divider" />
        {receipt.lines.map((line, index) => (
          <div key={index} className="receipt-row">
            <span>
              {line.name} x{line.quantity}
            </span>
            <span>{formatCurrency(line.subtotal)}</span>
          </div>
        ))}
        <div className="receipt-divider" />
        {orderTax > 0 && (
          <>
            <div className="receipt-row">
              <span>Subtotal</span>
              <span>{formatCurrency(orderSubtotal)}</span>
            </div>
            <div className="receipt-row">
              <span>Tax</span>
              <span>{formatCurrency(orderTax)}</span>
            </div>
          </>
        )}
        {receipt.giftCard && (
          <div className="receipt-row">
            <span>Gift card ({receipt.giftCard.code})</span>
            <span>-{formatCurrency(receipt.giftCard.amount)}</span>
          </div>
        )}
        {receipt.loyalty && (
          <div className="receipt-row">
            <span>Loyalty pts ({receipt.loyalty.points})</span>
            <span>-{formatCurrency(receipt.loyalty.value)}</span>
          </div>
        )}
        <div className="receipt-row receipt-total">
          <span>TOTAL ({PAYMENT_LABELS[receipt.remainderMethod]})</span>
          <span>{formatCurrency(total)}</span>
        </div>
        {receipt.order.tenderedCurrency && receipt.order.tenderedAmountInCurrency && (
          <div className="receipt-row">
            <span>Collected in {receipt.order.tenderedCurrency}</span>
            <span>
              {formatCurrency(receipt.order.tenderedAmountInCurrency, receipt.order.tenderedCurrency)}
            </span>
          </div>
        )}
        <div className="receipt-footer">Thank you for your purchase!</div>
      </div>

      <div className="card w-full overflow-hidden">
        <div className="flex items-center gap-2 border-b border-zinc-100 bg-light-grey px-5 py-3">
          <ReceiptIcon className="h-5 w-5 text-navy" />
          <h2 className="text-lg font-semibold text-navy">Receipt</h2>
        </div>
        <div className="flex flex-col">
          {receipt.lines.map((line, index) => (
            <div
              key={index}
              className={`flex items-center justify-between px-5 py-3 text-base ${
                index % 2 === 1 ? "bg-light-grey/40" : "bg-white"
              }`}
            >
              <span className="text-dark-text">
                {line.name} <span className="text-muted-text">×{line.quantity}</span>
              </span>
              <span className="font-medium text-dark-text">{formatCurrency(line.subtotal)}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-2 border-t border-zinc-200 bg-light-grey px-5 py-4">
          <div className="flex items-center justify-between text-base text-dark-text">
            <span>Subtotal</span>
            <span>{formatCurrency(orderSubtotal)}</span>
          </div>
          {orderTax > 0 && (
            <div className="flex items-center justify-between text-base text-dark-text">
              <span>Tax</span>
              <span>{formatCurrency(orderTax)}</span>
            </div>
          )}
          {receipt.giftCard && (
            <div className="flex items-center justify-between text-base text-teal">
              <span>Gift card ({receipt.giftCard.code})</span>
              <span>-{formatCurrency(receipt.giftCard.amount)}</span>
            </div>
          )}
          {receipt.loyalty && (
            <div className="flex items-center justify-between text-base text-teal">
              <span>Loyalty points ({receipt.loyalty.points})</span>
              <span>-{formatCurrency(receipt.loyalty.value)}</span>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-zinc-300 pt-2 text-xl font-bold text-navy">
            <span>Charged via {PAYMENT_LABELS[receipt.remainderMethod]}</span>
            <span>{formatCurrency(total)}</span>
          </div>
          {receipt.order.tenderedCurrency && receipt.order.tenderedAmountInCurrency && (
            <div className="flex items-center justify-between text-sm text-muted-text">
              <span>Collected in {receipt.order.tenderedCurrency}</span>
              <span>
                {formatCurrency(receipt.order.tenderedAmountInCurrency, receipt.order.tenderedCurrency)}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex gap-3">
        {/* Section 1.6: no custom Ctrl+P handling needed - the browser's own
            Ctrl+P already opens the print dialog, and globals.css's
            #printable-receipt @media print rule (unconditional, not gated
            behind this button) already isolates just the receipt for it.
            This button is a mouse-friendly equivalent, not the only path -
            the hint here just makes the shortcut discoverable. */}
        <button
          onClick={handlePrint}
          title="Ctrl+P also prints the receipt"
          className="btn-secondary py-3 px-6 text-base"
        >
          <Printer className="h-5 w-5" />
          Print Receipt <span className="text-muted-text">(Ctrl+P)</span>
        </button>
        <button onClick={onClose} className="btn-primary py-4 px-10 text-xl font-semibold">
          <Plus className="h-5 w-5" />
          New Sale
        </button>
      </div>
      </div>
    </Modal>
  );
}
