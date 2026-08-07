"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  ShoppingCart,
  Users,
  Truck,
  ArrowLeftRight,
  ReceiptText,
  FileText,
  ClipboardList,
  Undo2,
  Gift,
  Banknote,
  Percent,
  PackageSearch,
  Boxes,
  UploadCloud,
  ShieldCheck,
  LogOut,
  Store,
  ChevronDown,
  Calculator,
  Landmark,
} from "lucide-react";
import { clearSession, dashboardPathForRole, roleLabel, type StoredSession } from "@/lib/auth";
import { isFeatureEnabled } from "@/lib/features";

interface NavLink {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  links: NavLink[];
}

/**
 * The single place the app's navigation structure is defined - every authenticated
 * screen except POS (a different, cashier-facing workflow that needs its own full-
 * width no-sidebar layout) renders this via DashboardLayout. Adding a new screen later
 * means adding one entry here, not touching 18 header rows again.
 */
export default function Sidebar({ session }: { session: StoredSession }) {
  const pathname = usePathname();
  const router = useRouter();
  const { role } = session.user;
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  function toggleGroup(label: string) {
    setCollapsedGroups((prev) => ({ ...prev, [label]: !prev[label] }));
  }

  function handleLogout() {
    clearSession();
    router.push("/login");
  }

  function isActive(href: string) {
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const topLinks: NavLink[] =
    role === "SUPER_ADMIN"
      ? []
      : [
          // CASHIER's own dashboard IS /pos, so the two links would otherwise collide
          // (same href, same React key, and a redundant duplicate entry in the nav).
          ...(role === "CASHIER"
            ? []
            : [{ href: dashboardPathForRole(role), label: "Dashboard", icon: LayoutDashboard }]),
          { href: "/pos", label: "POS", icon: ShoppingCart },
          // A direct top-level link for CASHIER, same tier as POS itself - they have no
          // "Quotations" group entry to find this under (that list is ADMIN/MANAGER-only,
          // see below), and the only other path in was POS's own header link.
          ...(role === "CASHIER"
            ? [{ href: "/quotations/new", label: "New Quotation", icon: FileText }]
            : []),
        ];

  const groups: NavGroup[] =
    role === "SUPER_ADMIN"
      ? []
      : [
          {
            label: "Sell",
            icon: ReceiptText,
            links: [
              { href: "/orders", label: "Order History", icon: ReceiptText },
              // Quotations List is ADMIN/MANAGER-only on the backend, same as Returns
              // below - a cashier browsing here would just hit "Restricted area". They
              // still create/view/convert individual quotations via POS's own
              // "New quotation" link, which doesn't go through this list.
              ...(role === "ADMIN" || role === "MANAGER"
                ? [{ href: "/quotations", label: "Quotations", icon: FileText }]
                : []),
              // Returns is ADMIN/MANAGER-only on the backend - a cashier would just 403.
              ...(role === "ADMIN" || role === "MANAGER"
                ? [{ href: "/returns", label: "Returns", icon: Undo2 }]
                : []),
              // Gift Cards is CASHIER-accessible (view/redeem) unlike Returns above -
              // only hidden when the tenant has turned the feature off entirely.
              ...(isFeatureEnabled("giftCards")
                ? [{ href: "/gift-cards", label: "Gift Cards", icon: Gift }]
                : []),
              // Cheques is ADMIN/MANAGER-only on the backend, same as Returns.
              ...(isFeatureEnabled("cheques") && (role === "ADMIN" || role === "MANAGER")
                ? [{ href: "/cheques", label: "Cheques", icon: Banknote }]
                : []),
            ],
          },
          {
            label: "Products & Inventory",
            icon: PackageSearch,
            links: [
              { href: "/products", label: "Product Catalog", icon: PackageSearch },
              { href: "/inventory", label: "Inventory by Branch", icon: Boxes },
              { href: "/inventory/lookup", label: "Cross-Branch Lookup", icon: ArrowLeftRight },
              // MANAGER included alongside ADMIN - CSV import can now seed opening
              // stock for one branch at a time, which is exactly a manager's own scope.
              ...(role === "ADMIN" || role === "MANAGER"
                ? [{ href: "/products/import", label: "CSV Import", icon: UploadCloud }]
                : []),
              // ADMIN/MANAGER-only, same as Suppliers/Purchase Orders/Returns/Cheques -
              // a cashier doesn't manage pricing rules, only the till applies them.
              ...(isFeatureEnabled("promotions") && (role === "ADMIN" || role === "MANAGER")
                ? [{ href: "/promotions", label: "Promotions", icon: Percent }]
                : []),
            ],
          },
        ];

  const bottomLinks: NavLink[] =
    role === "SUPER_ADMIN"
      ? [{ href: "/super-admin", label: "All Businesses", icon: ShieldCheck }]
      : [
          { href: "/transfers", label: "Stock Transfers", icon: ArrowLeftRight },
          { href: "/customers", label: "Customers", icon: Users },
          // Suppliers/Purchase Orders are ADMIN/MANAGER-only on the backend - a cashier
          // would just 403.
          ...(role === "ADMIN" || role === "MANAGER"
            ? [
                { href: "/suppliers", label: "Suppliers", icon: Truck },
                { href: "/purchase-orders", label: "Purchase Orders", icon: ClipboardList },
                { href: "/accounting", label: "Accounting", icon: Calculator },
              ]
            : []),
          // Financial Tools is admin-only - low-frequency housekeeping (fixed assets,
          // fiscal periods, bank reconciliation, budgets, recurring transactions), not a
          // daily workflow even managers need.
          ...(role === "ADMIN"
            ? [{ href: "/financial-tools", label: "Financial Tools", icon: Landmark }]
            : []),
        ];

  return (
    <nav className="flex h-full w-56 shrink-0 flex-col border-r border-zinc-200 bg-white">
      <div className="flex items-center gap-2 border-b border-zinc-100 px-4 py-4">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-navy">
          <Store className="h-4 w-4 text-white" />
        </span>
        <span className="text-sm font-semibold text-navy">YourPOS</span>
      </div>

      <div className="flex flex-1 flex-col gap-1 overflow-y-auto px-2 py-3">
        {topLinks.map((link) => (
          <SidebarLink key={link.href} link={link} active={isActive(link.href)} />
        ))}

        {groups.map((group) => {
          const collapsed = collapsedGroups[group.label];
          const groupActive = group.links.some((l) => isActive(l.href));
          return (
            <div key={group.label} className="flex flex-col">
              <button
                type="button"
                onClick={() => toggleGroup(group.label)}
                className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-150 ${
                  groupActive ? "text-navy" : "text-muted-text hover:text-dark-text"
                }`}
              >
                <group.icon className="h-4 w-4" />
                <span className="flex-1 text-left">{group.label}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-150 ${collapsed ? "-rotate-90" : ""}`}
                />
              </button>
              {!collapsed && (
                <div className="ml-4 flex flex-col gap-0.5 border-l border-zinc-100 pl-2">
                  {group.links.map((link) => (
                    <SidebarLink key={link.href} link={link} active={isActive(link.href)} compact />
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {bottomLinks.map((link) => (
          <SidebarLink key={link.href} link={link} active={isActive(link.href)} />
        ))}
      </div>

      <div className="border-t border-zinc-100 p-2">
        <div className="px-3 py-1.5">
          <p className="truncate text-sm font-medium text-dark-text">{session.user.name}</p>
          <p className="truncate text-xs text-muted-text">{roleLabel(session.user.role)}</p>
        </div>
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-muted-text transition-colors duration-150 hover:bg-error-bg hover:text-error"
        >
          <LogOut className="h-4 w-4" />
          Log out
        </button>
      </div>
    </nav>
  );
}

function SidebarLink({
  link,
  active,
  compact = false,
}: {
  link: NavLink;
  active: boolean;
  compact?: boolean;
}) {
  return (
    <Link
      href={link.href}
      className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-150 ${
        compact ? "py-1.5" : ""
      } ${
        active
          ? "bg-teal/10 text-teal"
          : "text-dark-text hover:bg-light-grey hover:text-navy"
      }`}
    >
      <link.icon className="h-4 w-4 shrink-0" />
      <span className="truncate">{link.label}</span>
    </Link>
  );
}
