"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  PackageSearch,
  Users,
  Truck,
  LayoutDashboard,
  ShoppingCart,
  ReceiptText,
  History,
  ArrowRight,
  Command,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { dashboardPathForRole, type UserRole } from "@/lib/auth";
import { getRecentlyViewed, type RecentEntry } from "@/lib/recentlyViewed";
import type { PaginatedProducts, PaginatedCustomers, Supplier } from "@/lib/types";

interface PaletteItem {
  key: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  sublabel?: string;
  href: string;
  group: "Go to" | "Products" | "Customers" | "Suppliers" | "Recent";
}

function staticRoutes(role: UserRole): PaletteItem[] {
  const routes: PaletteItem[] = [
    { key: "nav-dashboard", icon: LayoutDashboard, label: "Dashboard", href: dashboardPathForRole(role), group: "Go to" },
    { key: "nav-pos", icon: ShoppingCart, label: "POS", href: "/pos", group: "Go to" },
    { key: "nav-orders", icon: ReceiptText, label: "Order History", href: "/orders", group: "Go to" },
    { key: "nav-products", icon: PackageSearch, label: "Product Catalog", href: "/products", group: "Go to" },
    { key: "nav-customers", icon: Users, label: "Customers", href: "/customers", group: "Go to" },
  ];
  if (role === "ADMIN" || role === "MANAGER") {
    routes.push(
      { key: "nav-suppliers", icon: Truck, label: "Suppliers", href: "/suppliers", group: "Go to" },
      { key: "nav-pos-orders", icon: ReceiptText, label: "Purchase Orders", href: "/purchase-orders", group: "Go to" },
    );
  }
  return routes;
}

const RECENT_ICON: Record<RecentEntry["type"], React.ComponentType<{ className?: string }>> = {
  product: PackageSearch,
  customer: Users,
  supplier: Truck,
};

/**
 * UI-HIGH-06: Ctrl+K / Cmd+K command palette. Mounted once in
 * DashboardLayout (every authenticated screen except POS, which is its own
 * full-width workflow and unlikely to need mid-sale navigation away).
 */
export default function CommandPalette({ role }: { role: UserRole }) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<PaletteItem[]>([]);
  const [customers, setCustomers] = useState<PaletteItem[]>([]);
  const [suppliers, setSuppliers] = useState<PaletteItem[]>([]);
  const [recent, setRecent] = useState<RecentEntry[]>([]);
  const [highlighted, setHighlighted] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const allSuppliersRef = useRef<Supplier[] | null>(null);
  const requestIdRef = useRef(0);

  // Global trigger, independent of focus - a cashier-adjacent admin screen
  // shouldn't require clicking into the page body first.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      } else if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setHighlighted(0);
      setRecent(getRecentlyViewed());
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !query.trim()) {
      setProducts([]);
      setCustomers([]);
      setSuppliers([]);
      return;
    }
    const requestId = ++requestIdRef.current;
    const timeoutId = setTimeout(async () => {
      const q = query.trim();
      try {
        const [productRes, customerRes] = await Promise.all([
          apiFetch<PaginatedProducts>(`/products?search=${encodeURIComponent(q)}&pageSize=5`).catch(() => null),
          apiFetch<PaginatedCustomers>(`/customers?search=${encodeURIComponent(q)}&pageSize=5`).catch(() => null),
        ]);
        if (requestId !== requestIdRef.current) return;

        setProducts(
          (productRes?.data ?? []).map((p) => ({
            key: `product-${p.id}`,
            icon: PackageSearch,
            label: p.name,
            sublabel: p.sku ?? undefined,
            href: `/products/${p.id}`,
            group: "Products" as const,
          })),
        );
        setCustomers(
          (customerRes?.data ?? []).map((c) => ({
            key: `customer-${c.id}`,
            icon: Users,
            label: c.name,
            sublabel: c.phone ?? undefined,
            href: `/customers/${c.id}`,
            group: "Customers" as const,
          })),
        );

        // Suppliers has no server-side search endpoint - fetch the (capped)
        // list once per palette session and filter client-side, same cap
        // suppliers.service.ts itself already uses.
        if ((role === "ADMIN" || role === "MANAGER") && !allSuppliersRef.current) {
          allSuppliersRef.current = await apiFetch<Supplier[]>("/suppliers").catch(() => []);
        }
        const supplierMatches = (allSuppliersRef.current ?? [])
          .filter((s) => s.name.toLowerCase().includes(q.toLowerCase()))
          .slice(0, 5);
        if (requestId !== requestIdRef.current) return;
        setSuppliers(
          supplierMatches.map((s) => ({
            key: `supplier-${s.id}`,
            icon: Truck,
            label: s.name,
            sublabel: s.phone ?? undefined,
            href: `/suppliers/${s.id}`,
            group: "Suppliers" as const,
          })),
        );
      } catch {
        // Non-fatal: static routes still work even if search fails.
      }
    }, 250);
    return () => clearTimeout(timeoutId);
  }, [query, isOpen, role]);

  const items = useMemo<PaletteItem[]>(() => {
    if (!query.trim()) {
      const recentItems: PaletteItem[] = recent.map((r) => ({
        key: `recent-${r.type}-${r.id}`,
        icon: RECENT_ICON[r.type],
        label: r.label,
        href: r.href,
        group: "Recent" as const,
      }));
      return [...recentItems, ...staticRoutes(role)];
    }
    const q = query.trim().toLowerCase();
    const matchingRoutes = staticRoutes(role).filter((r) => r.label.toLowerCase().includes(q));
    return [...matchingRoutes, ...products, ...customers, ...suppliers];
  }, [query, recent, products, customers, suppliers, role]);

  function go(href: string) {
    setIsOpen(false);
    router.push(href);
  }

  if (!isOpen) return null;

  // Group headers rendered once per contiguous group, in the order items appear.
  let lastGroup: string | null = null;

  return (
    <div
      onClick={() => setIsOpen(false)}
      className="fixed inset-0 z-50 flex items-start justify-center bg-navy/40 px-4 pt-24 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[70vh] w-full max-w-lg flex-col overflow-hidden rounded-lg bg-white shadow-xl"
      >
        <div className="flex items-center gap-2 border-b border-zinc-100 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-muted-text" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlighted(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setHighlighted((i) => Math.min(i + 1, items.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setHighlighted((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter" && items[highlighted]) {
                e.preventDefault();
                go(items[highlighted].href);
              }
            }}
            placeholder="Search products, customers, suppliers, or jump to a page..."
            className="w-full border-none bg-transparent text-sm text-dark-text outline-none placeholder:text-muted-text"
          />
          <kbd className="rounded border border-zinc-200 bg-light-grey px-1.5 py-0.5 text-xs text-muted-text">Esc</kbd>
        </div>

        <div className="flex-1 overflow-y-auto py-2">
          {items.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-muted-text">No matches.</p>
          )}
          {items.map((item, index) => {
            const showHeader = item.group !== lastGroup;
            lastGroup = item.group;
            return (
              <div key={item.key}>
                {showHeader && (
                  <p className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-text first:pt-1">
                    {item.group}
                  </p>
                )}
                <button
                  onClick={() => go(item.href)}
                  onMouseEnter={() => setHighlighted(index)}
                  className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors duration-100 ${
                    highlighted === index ? "bg-teal/10 text-teal" : "text-dark-text hover:bg-light-grey"
                  }`}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  <span className="flex-1 truncate">
                    {item.label}
                    {item.sublabel && <span className="ml-1.5 text-xs text-muted-text">{item.sublabel}</span>}
                  </span>
                  {highlighted === index && <ArrowRight className="h-3.5 w-3.5 shrink-0" />}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1 border-t border-zinc-100 px-4 py-2 text-xs text-muted-text">
          <Command className="h-3 w-3" />
          <span>K to toggle · ↑↓ to navigate · Enter to go</span>
        </div>
      </div>
    </div>
  );
}

/** Small trigger button, for screens that want an explicit affordance
 * alongside the global Ctrl+K shortcut - not required, purely discoverable. */
export function CommandPaletteHint() {
  return (
    <span className="hidden items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs text-muted-text lg:inline-flex">
      <Command className="h-3 w-3" />K
    </span>
  );
}
